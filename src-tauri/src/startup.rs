use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::Mutex;
use std::thread::{self, JoinHandle};

pub struct PreloadedStartupDocument {
    pub path: PathBuf,
    pub bytes: Vec<u8>,
    pub name: String,
    pub import_format: Option<String>,
    pub registered: bool,
}

pub struct StartupPreload {
    handle: JoinHandle<Result<PreloadedStartupDocument, String>>,
}

impl StartupPreload {
    pub fn is_finished(&self) -> bool {
        self.handle.is_finished()
    }

    pub fn into_result(self) -> Result<PreloadedStartupDocument, String> {
        self.handle
            .join()
            .map_err(|_| "Could not open the startup document.".to_string())?
    }
}

enum StartupState {
    Error(String),
    Preloading {
        #[cfg(test)]
        path: PathBuf,
        handle: JoinHandle<Result<PreloadedStartupDocument, String>>,
    },
}

pub struct StartupDocument {
    has_document: bool,
    initial_title: String,
    state: Mutex<Option<StartupState>>,
}

fn read_startup_file(path: PathBuf) -> Result<PreloadedStartupDocument, String> {
    let name = crate::files::document_name(&path);
    if path.extension().is_some_and(|extension| extension.eq_ignore_ascii_case("docx")) {
        let bytes = crate::files::read_document(&path)?;
        Ok(PreloadedStartupDocument { path, bytes, name, import_format: None, registered: true })
    } else {
        let (bytes, format) = crate::files::read_import(&path)?;
        Ok(PreloadedStartupDocument { path, bytes, name, import_format: Some(format), registered: false })
    }
}

impl StartupDocument {
    pub fn from_args(arguments: impl IntoIterator<Item = OsString>) -> Self {
        let mut arguments = arguments.into_iter().skip(1);
        let parsed = arguments.next().map(|argument| {
            if arguments.next().is_some() {
                return Err("Open one DOCX file per window.".into());
            }
            let path = PathBuf::from(argument);
            let supported = path.extension().is_some_and(|extension| {
                extension.eq_ignore_ascii_case("docx")
                    || crate::files::IMPORT_EXTENSIONS.iter().any(|import| extension.eq_ignore_ascii_case(import))
            });
            if !supported {
                return Err("Choose a DOCX, markdown, HTML, text, or ODT file.".into());
            }
            Ok(path)
        });

        // Treat argument errors as pending startup work so the frontend surfaces the error.
        let has_document = parsed.is_some();
        let (initial_title, state) = match parsed {
            None => ("Untitled.docx | InsynDoc".to_string(), None),
            Some(Err(message)) => ("Untitled.docx | InsynDoc".to_string(), Some(StartupState::Error(message))),
            Some(Ok(path)) => {
                let title = format!("{} | InsynDoc", crate::files::document_name(&path));
                let read_path = path.clone();
                let handle = thread::spawn(move || read_startup_file(read_path));
                (
                    title,
                    Some(StartupState::Preloading {
                        #[cfg(test)]
                        path,
                        handle,
                    }),
                )
            }
        };

        Self {
            has_document,
            initial_title,
            state: Mutex::new(state),
        }
    }

    pub fn has_document(&self) -> bool {
        self.has_document
    }

    pub fn initial_title(&self) -> String {
        self.initial_title.clone()
    }

    #[cfg(test)]
    pub fn take(&self) -> Result<Option<PathBuf>, String> {
        let entry = self
            .state
            .lock()
            .map_err(|_| "The startup document is unavailable. Reopen the app.".to_string())?
            .take();
        match entry {
            None => Ok(None),
            Some(StartupState::Error(message)) => Err(message),
            Some(StartupState::Preloading { path, handle }) => {
                // Wait for the background read to close the file handle before returning.
                let _ = handle.join();
                Ok(Some(path))
            }
        }
    }

    pub fn take_preloaded(&self) -> Result<Option<StartupPreload>, String> {
        let entry = self
            .state
            .lock()
            .map_err(|_| "The startup document is unavailable. Reopen the app.".to_string())?
            .take();
        match entry {
            None => Ok(None),
            Some(StartupState::Error(message)) => Err(message),
            Some(StartupState::Preloading { handle, .. }) => Ok(Some(StartupPreload { handle })),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsString;

    #[test]
    fn opens_a_unicode_path_with_spaces_once_without_splitting_it() {
        let path = PathBuf::from("C:/Users/Writer/Downloads/Résumé Final.DOCX");
        let startup = StartupDocument::from_args([OsString::from("insyndoc.exe"), path.clone().into_os_string()]);
        assert_eq!(startup.take().unwrap(), Some(path));
        assert_eq!(startup.take().unwrap(), None);
    }

    #[test]
    fn starts_blank_without_a_document_argument() {
        let startup = StartupDocument::from_args([OsString::from("insyndoc.exe")]);
        assert_eq!(startup.take().unwrap(), None);
    }

    #[test]
    fn rejects_non_docx_and_multiple_document_arguments_once() {
        for arguments in [
            vec!["insyndoc.exe", "Document.pdf"],
            vec!["insyndoc.exe", "One.docx", "Two.docx"],
            vec!["insyndoc.exe", "--unexpected"]
        ] {
            let startup = StartupDocument::from_args(arguments.into_iter().map(OsString::from));
            assert!(startup.take().is_err());
            assert_eq!(startup.take().unwrap(), None);
        }
    }

    #[test]
    fn validates_downloaded_documents_and_preserves_the_original_file() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("Downloaded Report.docx");
        let package = b"PK\x03\x04Example Package";
        std::fs::write(&path, package).unwrap();
        let startup = StartupDocument::from_args([OsString::from("insyndoc.exe"), path.clone().into_os_string()]);
        let selected = startup.take().unwrap().unwrap();
        assert_eq!(crate::files::read_document(&selected).unwrap(), package);
        assert_eq!(std::fs::read(&path).unwrap(), package);
        std::fs::write(&path, b"Not A DOCX").unwrap();
        assert!(crate::files::read_document(&path).is_err());
        std::fs::remove_file(&path).unwrap();
        assert!(crate::files::read_document(&path).is_err());
    }

    #[test]
    fn preloads_startup_document_and_exposes_initial_title_and_presence() {
        let blank = StartupDocument::from_args([OsString::from("insyndoc.exe")]);
        assert!(!blank.has_document());
        assert_eq!(blank.initial_title(), "Untitled.docx | InsynDoc");
        assert!(blank.take_preloaded().unwrap().is_none());

        let directory = tempfile::tempdir().unwrap();
        let docx_path = directory.path().join("Quarterly Report.docx");
        let package = b"PK\x03\x04Preloaded Package";
        std::fs::write(&docx_path, package).unwrap();
        let startup = StartupDocument::from_args([OsString::from("insyndoc.exe"), docx_path.clone().into_os_string()]);
        assert!(startup.has_document());
        assert_eq!(startup.initial_title(), "Quarterly Report.docx | InsynDoc");
        let preloaded = startup.take_preloaded().unwrap().unwrap().into_result().unwrap();
        assert_eq!(preloaded.path, docx_path);
        assert_eq!(preloaded.bytes, package);
        assert_eq!(preloaded.name, "Quarterly Report.docx");
        assert_eq!(preloaded.import_format, None);
        assert!(preloaded.registered);
        assert!(startup.take_preloaded().unwrap().is_none());

        let markdown_path = directory.path().join("Notes.md");
        std::fs::write(&markdown_path, b"# Notes").unwrap();
        let import_startup = StartupDocument::from_args([OsString::from("insyndoc.exe"), markdown_path.clone().into_os_string()]);
        assert!(import_startup.has_document());
        assert_eq!(import_startup.initial_title(), "Notes.md | InsynDoc");
        let imported = import_startup.take_preloaded().unwrap().unwrap().into_result().unwrap();
        assert_eq!(imported.bytes, b"# Notes");
        assert_eq!(imported.import_format.as_deref(), Some("md"));
        assert!(!imported.registered);
    }
}
