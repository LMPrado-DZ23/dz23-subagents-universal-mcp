use napi::bindgen_prelude::*;
use napi_derive::napi;

#[cfg(windows)]
mod nt_open;

mod windows_job;
#[cfg(windows)]
pub use windows_job::{WindowsJobProcess, WindowsJobStartOptions};

#[napi(object)]
pub struct DirectoryEntry {
    pub name: String,
    pub kind: String,
}

#[cfg(windows)]
mod platform {
    use super::nt_open::{open_relative, Handle};
    use super::*;
    use std::{ffi::OsStr, os::windows::ffi::OsStrExt, ptr, sync::Mutex};
    use windows_sys::Win32::{
        Foundation::{GetLastError, HANDLE, INVALID_HANDLE_VALUE},
        Storage::FileSystem::{
            CreateFileW, FileAttributeTagInfo, FileIdExtdDirectoryInfo,
            FileIdExtdDirectoryRestartInfo, FileIdInfo, FileStandardInfo,
            GetFileInformationByHandle, GetFileInformationByHandleEx, ReadFile,
            BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_DIRECTORY, FILE_ATTRIBUTE_REPARSE_POINT,
            FILE_ATTRIBUTE_TAG_INFO, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
            FILE_ID_128, FILE_ID_EXTD_DIR_INFO, FILE_ID_INFO, FILE_LIST_DIRECTORY,
            FILE_READ_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, FILE_STANDARD_INFO,
            OPEN_EXISTING,
        },
    };

    const ERROR_NO_MORE_FILES: u32 = 18;
    const MAX_DIRECTORY_SCAN: usize = 100_000;
    struct Inner {
        root: Handle,
        gate: Mutex<()>,
    }
    unsafe impl Send for Inner {}
    unsafe impl Sync for Inner {}

    pub struct SecureRoot {
        inner: Inner,
    }

    fn err(message: impl Into<String>) -> Error {
        Error::from_reason(message.into())
    }
    fn wide(value: &OsStr) -> Vec<u16> {
        value.encode_wide().chain(Some(0)).collect()
    }
    fn components(relative: &str) -> Result<Vec<String>> {
        if relative.contains('\0') || relative.starts_with(['\\', '/']) || relative.contains(':') {
            return Err(err("relative path required"));
        }
        let mut out = Vec::new();
        for part in relative.split(['\\', '/']) {
            match part {
                "" | "." => {}
                ".." => return Err(err("parent traversal denied")),
                value => out.push(value.to_owned()),
            }
        }
        Ok(out)
    }
    fn win_error(label: &str) -> Error {
        let code = unsafe { GetLastError() };
        err(format!("{label} failed with Win32 error {code}"))
    }
    fn info<T: Default>(handle: HANDLE, class: i32) -> Result<T> {
        let mut value = T::default();
        let ok = unsafe {
            GetFileInformationByHandleEx(
                handle,
                class,
                &mut value as *mut _ as _,
                std::mem::size_of::<T>() as u32,
            )
        };
        if ok == 0 {
            return Err(win_error("GetFileInformationByHandleEx"));
        }
        Ok(value)
    }
    fn is_zero_id(id: &FILE_ID_128) -> bool {
        id.Identifier.iter().all(|b| *b == 0)
    }

    fn enumerate(
        handle: HANDLE,
        wanted: Option<&str>,
        limit: usize,
    ) -> Result<Vec<(String, FILE_ID_128, u32, u32)>> {
        let mut found = Vec::new();
        let mut buffer = vec![0u64; 8192];
        let mut first = true;
        let mut scanned = 0usize;
        loop {
            let class = if first {
                FileIdExtdDirectoryRestartInfo
            } else {
                FileIdExtdDirectoryInfo
            };
            let ok = unsafe {
                GetFileInformationByHandleEx(
                    handle,
                    class,
                    buffer.as_mut_ptr() as _,
                    (buffer.len() * 8) as u32,
                )
            };
            if ok == 0 {
                if unsafe { GetLastError() } == ERROR_NO_MORE_FILES {
                    break;
                }
                return Err(win_error("handle directory enumeration"));
            }
            first = false;
            let mut offset = 0usize;
            loop {
                let entry = unsafe {
                    &*((buffer.as_ptr() as *const u8).add(offset) as *const FILE_ID_EXTD_DIR_INFO)
                };
                let units = (entry.FileNameLength as usize) / 2;
                let name = String::from_utf16_lossy(unsafe {
                    std::slice::from_raw_parts(entry.FileName.as_ptr(), units)
                });
                scanned += 1;
                if scanned > MAX_DIRECTORY_SCAN {
                    return Err(err("directory entry scan limit exceeded"));
                }
                if name != "."
                    && name != ".."
                    && wanted.map_or(true, |w| w.eq_ignore_ascii_case(&name))
                {
                    if is_zero_id(&entry.FileId) {
                        return Err(err("filesystem does not provide 128-bit file identifiers"));
                    }
                    found.push((
                        name,
                        entry.FileId,
                        entry.FileAttributes,
                        entry.ReparsePointTag,
                    ));
                    if wanted.is_some() || found.len() >= limit {
                        return Ok(found);
                    }
                }
                if entry.NextEntryOffset == 0 {
                    break;
                }
                offset += entry.NextEntryOffset as usize;
            }
        }
        Ok(found)
    }

    impl SecureRoot {
        pub fn open(root_path: &str, expected_device: u64, expected_inode: u64) -> Result<Self> {
            let path = std::path::Path::new(root_path);
            let mut parts = path.components();
            let drive = parts
                .next()
                .ok_or_else(|| err("local drive root required"))?;
            let drive_text = drive.as_os_str().to_string_lossy();
            if drive_text.len() != 2 || !drive_text.ends_with(':') {
                return Err(err(
                    "only local drive-letter workspaces are supported on Windows",
                ));
            }
            if !matches!(parts.next(), Some(std::path::Component::RootDir)) {
                return Err(err("absolute drive-rooted workspace path required"));
            }
            let drive_root = format!(r"{}\", drive_text);
            let rw = wide(OsStr::new(&drive_root));
            let root = unsafe {
                CreateFileW(
                    rw.as_ptr(),
                    FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES,
                    FILE_SHARE_READ | FILE_SHARE_WRITE,
                    ptr::null(),
                    OPEN_EXISTING,
                    FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT,
                    ptr::null_mut(),
                )
            };
            if root == INVALID_HANDLE_VALUE {
                return Err(win_error("open workspace root"));
            }
            let mut root_handle = unsafe { Handle::from_raw(root) };
            let root_tag: FILE_ATTRIBUTE_TAG_INFO = info(root, FileAttributeTagInfo)?;
            if root_tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                return Err(err("volume root may not be a reparse point"));
            }
            let root_standard: FILE_STANDARD_INFO = info(root, FileStandardInfo)?;
            if !root_standard.Directory {
                return Err(err("volume root is not a directory"));
            }
            for component in parts {
                match component {
                    std::path::Component::Normal(name) => {
                        root_handle =
                            open_relative(root_handle.raw(), &name.to_string_lossy(), true)
                                .map_err(err)?;
                    }
                    std::path::Component::CurDir => {}
                    _ => return Err(err("unsupported workspace root path component")),
                }
            }
            let _root_id: FILE_ID_INFO = info(root_handle.raw(), FileIdInfo)
                .map_err(|_| err("workspace filesystem lacks required file ID support"))?;
            let mut legacy_id = BY_HANDLE_FILE_INFORMATION::default();
            if unsafe { GetFileInformationByHandle(root_handle.raw(), &mut legacy_id) } == 0 {
                return Err(win_error("read workspace root identity"));
            }
            let actual_device = u64::from(legacy_id.dwVolumeSerialNumber);
            let actual_inode =
                (u64::from(legacy_id.nFileIndexHigh) << 32) | u64::from(legacy_id.nFileIndexLow);
            if actual_device != expected_device || actual_inode != expected_inode {
                return Err(err("workspace root changed during authorization"));
            }
            let standard: FILE_STANDARD_INFO = info(root_handle.raw(), FileStandardInfo)?;
            if !standard.Directory {
                return Err(err("workspace root must be a directory"));
            }
            let _ = enumerate(root_handle.raw(), None, 1)?;
            Ok(Self {
                inner: Inner {
                    root: root_handle,
                    gate: Mutex::new(()),
                },
            })
        }

        fn open_dir(&self, relative: &str) -> Result<Handle> {
            let mut duplicated = ptr::null_mut();
            let process = unsafe { windows_sys::Win32::System::Threading::GetCurrentProcess() };
            let ok = unsafe {
                windows_sys::Win32::Foundation::DuplicateHandle(
                    process,
                    self.inner.root.raw(),
                    process,
                    &mut duplicated,
                    0,
                    0,
                    windows_sys::Win32::Foundation::DUPLICATE_SAME_ACCESS,
                )
            };
            if ok == 0 {
                return Err(win_error("duplicate workspace root handle"));
            }
            let mut current = unsafe { Handle::from_raw(duplicated) };
            for part in components(relative)? {
                current = open_relative(current.raw(), &part, true).map_err(err)?;
            }
            Ok(current)
        }

        pub fn list(&self, relative: &str, limit: u32) -> Result<Vec<DirectoryEntry>> {
            let _guard = self
                .inner
                .gate
                .lock()
                .map_err(|_| err("workspace handle lock poisoned"))?;
            let dir = self.open_dir(relative)?;
            let items = enumerate(dir.raw(), None, limit as usize + 1)?;
            Ok(items
                .into_iter()
                .take(limit as usize)
                .map(|(name, _, attrs, tag)| DirectoryEntry {
                    kind: if attrs & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
                        format!("reparse:{tag:08x}")
                    } else if attrs & FILE_ATTRIBUTE_DIRECTORY != 0 {
                        "directory".to_owned()
                    } else {
                        "file".to_owned()
                    },
                    name,
                })
                .collect())
        }

        pub fn read(&self, relative: &str, max_bytes: u32) -> Result<Buffer> {
            let _guard = self
                .inner
                .gate
                .lock()
                .map_err(|_| err("workspace handle lock poisoned"))?;
            let mut parts = components(relative)?;
            let leaf = parts.pop().ok_or_else(|| err("file path required"))?;
            let parent = self.open_dir(&parts.join("\\"))?;
            let file = open_relative(parent.raw(), &leaf, false).map_err(err)?;
            let standard: FILE_STANDARD_INFO = info(file.raw(), FileStandardInfo)?;
            if standard.EndOfFile < 0 || standard.EndOfFile as u64 > max_bytes as u64 {
                return Err(err("workspace file size limit exceeded"));
            }
            let mut data = vec![0u8; standard.EndOfFile as usize];
            let mut offset = 0usize;
            while offset < data.len() {
                let mut read = 0u32;
                let ok = unsafe {
                    ReadFile(
                        file.raw(),
                        data[offset..].as_mut_ptr(),
                        (data.len() - offset).min(u32::MAX as usize) as u32,
                        &mut read,
                        ptr::null_mut(),
                    )
                };
                if ok == 0 {
                    return Err(win_error("read workspace file"));
                }
                if read == 0 {
                    break;
                }
                offset += read as usize;
            }
            data.truncate(offset);
            Ok(data.into())
        }
    }

    impl Drop for SecureRoot {
        fn drop(&mut self) {}
    }
}

#[cfg(target_os = "linux")]
mod platform {
    use super::*;
    use std::{
        ffi::CString,
        fs::File,
        io::Read,
        os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd},
        sync::Mutex,
    };

    const RESOLVE_NO_XDEV: u64 = 0x01;
    const RESOLVE_NO_MAGICLINKS: u64 = 0x02;
    const RESOLVE_NO_SYMLINKS: u64 = 0x04;
    const RESOLVE_BENEATH: u64 = 0x08;
    const RESOLVE_IN_ROOT: u64 = 0x10;
    const MAX_DIRECTORY_SCAN: usize = 100_000;

    #[repr(C)]
    struct OpenHow {
        flags: u64,
        mode: u64,
        resolve: u64,
    }

    struct Inner {
        root: OwnedFd,
        gate: Mutex<()>,
    }
    pub struct SecureRoot {
        inner: Inner,
    }

    fn err(message: impl Into<String>) -> Error {
        Error::from_reason(message.into())
    }
    fn components(relative: &str) -> Result<Vec<String>> {
        if relative.starts_with('/') || relative.contains('\0') {
            return Err(err("relative path required"));
        }
        let mut out = Vec::new();
        for part in relative.split('/') {
            match part {
                "" | "." => {}
                ".." => return Err(err("parent traversal denied")),
                value => out.push(value.to_owned()),
            }
        }
        Ok(out)
    }
    fn openat2(dirfd: RawFd, path: &str, flags: i32, resolve: u64) -> Result<OwnedFd> {
        let path = CString::new(path).map_err(|_| err("path contains NUL"))?;
        let how = OpenHow {
            flags: (flags | libc::O_CLOEXEC) as u64,
            mode: 0,
            resolve,
        };
        let fd = unsafe {
            libc::syscall(
                libc::SYS_openat2,
                dirfd,
                path.as_ptr(),
                &how,
                std::mem::size_of::<OpenHow>(),
            ) as i32
        };
        if fd < 0 {
            return Err(err(format!(
                "secure openat2 failed: {}",
                std::io::Error::last_os_error()
            )));
        }
        Ok(unsafe { OwnedFd::from_raw_fd(fd) })
    }
    fn walk_dir(root: RawFd, parts: &[String]) -> Result<OwnedFd> {
        let duplicate = unsafe { libc::dup(root) };
        if duplicate < 0 {
            return Err(err("duplicate workspace descriptor failed"));
        }
        let mut current = unsafe { OwnedFd::from_raw_fd(duplicate) };
        for part in parts {
            current = openat2(
                current.as_raw_fd(),
                part,
                libc::O_PATH | libc::O_DIRECTORY,
                RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS | RESOLVE_NO_XDEV,
            )?;
        }
        Ok(current)
    }

    impl SecureRoot {
        pub fn open(root: &str, expected_device: u64, expected_inode: u64) -> Result<Self> {
            let slash = CString::new("/").unwrap();
            let base = unsafe {
                libc::open(
                    slash.as_ptr(),
                    libc::O_PATH | libc::O_DIRECTORY | libc::O_CLOEXEC,
                )
            };
            if base < 0 {
                return Err(err("cannot open filesystem root"));
            }
            let base = unsafe { OwnedFd::from_raw_fd(base) };
            if !root.starts_with('/') || root.contains('\0') {
                return Err(err("absolute workspace root required"));
            }
            let text = root.trim_start_matches('/');
            let text = if text.is_empty() { "." } else { text };
            let fd = openat2(
                base.as_raw_fd(),
                text,
                libc::O_PATH | libc::O_DIRECTORY,
                RESOLVE_IN_ROOT | RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS,
            )?;
            let mut identity: libc::stat = unsafe { std::mem::zeroed() };
            if unsafe { libc::fstat(fd.as_raw_fd(), &mut identity) } != 0 {
                return Err(err("cannot read workspace root identity"));
            }
            if identity.st_dev as u64 != expected_device || identity.st_ino != expected_inode {
                return Err(err("workspace root changed during authorization"));
            }
            Ok(Self {
                inner: Inner {
                    root: fd,
                    gate: Mutex::new(()),
                },
            })
        }

        pub fn list(&self, relative: &str, limit: u32) -> Result<Vec<DirectoryEntry>> {
            let _guard = self
                .inner
                .gate
                .lock()
                .map_err(|_| err("workspace descriptor lock poisoned"))?;
            let dir = walk_dir(self.inner.root.as_raw_fd(), &components(relative)?)?;
            // walk_dir keeps O_PATH descriptors for safe traversal; fdopendir needs a readable fd.
            let readable = openat2(
                dir.as_raw_fd(),
                ".",
                libc::O_RDONLY | libc::O_DIRECTORY,
                RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS | RESOLVE_NO_XDEV,
            )?;
            let dup = unsafe { libc::dup(readable.as_raw_fd()) };
            if dup < 0 {
                return Err(err("duplicate directory descriptor failed"));
            }
            let stream = unsafe { libc::fdopendir(dup) };
            if stream.is_null() {
                unsafe {
                    libc::close(dup);
                }
                return Err(err("fdopendir failed"));
            }
            let mut out = Vec::new();
            let mut scanned = 0usize;
            loop {
                let item = unsafe { libc::readdir(stream) };
                if item.is_null() {
                    break;
                }
                let bytes = unsafe { std::ffi::CStr::from_ptr((*item).d_name.as_ptr()) }.to_bytes();
                if bytes == b"." || bytes == b".." {
                    continue;
                }
                scanned += 1;
                if scanned > MAX_DIRECTORY_SCAN {
                    unsafe {
                        libc::closedir(stream);
                    }
                    return Err(err("directory entry scan limit exceeded"));
                }
                let name = String::from_utf8_lossy(bytes).into_owned();
                let child = openat2(
                    dir.as_raw_fd(),
                    &name,
                    libc::O_PATH | libc::O_NOFOLLOW,
                    RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS | RESOLVE_NO_XDEV,
                );
                let kind = match child {
                    Ok(fd) => {
                        let mut st: libc::stat = unsafe { std::mem::zeroed() };
                        if unsafe { libc::fstat(fd.as_raw_fd(), &mut st) } != 0 {
                            continue;
                        }
                        if st.st_mode & libc::S_IFMT == libc::S_IFDIR {
                            "directory"
                        } else if st.st_mode & libc::S_IFMT == libc::S_IFREG {
                            "file"
                        } else {
                            "other"
                        }
                        .to_owned()
                    }
                    Err(_) => "symlink_or_unavailable".to_owned(),
                };
                if out.len() < limit as usize {
                    out.push(DirectoryEntry { name, kind });
                }
            }
            unsafe {
                libc::closedir(stream);
            }
            Ok(out)
        }

        pub fn read(&self, relative: &str, max_bytes: u32) -> Result<Buffer> {
            let _guard = self
                .inner
                .gate
                .lock()
                .map_err(|_| err("workspace descriptor lock poisoned"))?;
            let mut parts = components(relative)?;
            let leaf = parts.pop().ok_or_else(|| err("file path required"))?;
            let parent = walk_dir(self.inner.root.as_raw_fd(), &parts)?;
            // O_PATH pins the directory entry without opening a FIFO/device for I/O.
            // Validate its type first so N-API cannot block on a FIFO or trigger a device open.
            let pinned = openat2(
                parent.as_raw_fd(),
                &leaf,
                libc::O_PATH | libc::O_NOFOLLOW,
                RESOLVE_BENEATH | RESOLVE_NO_SYMLINKS | RESOLVE_NO_MAGICLINKS | RESOLVE_NO_XDEV,
            )?;
            let mut st: libc::stat = unsafe { std::mem::zeroed() };
            if unsafe { libc::fstat(pinned.as_raw_fd(), &mut st) } != 0 {
                return Err(err("fstat workspace file failed"));
            }
            if st.st_mode & libc::S_IFMT != libc::S_IFREG {
                return Err(err("only regular files may be read"));
            }
            if st.st_nlink != 1 {
                return Err(err("hardlinked files denied"));
            }
            if st.st_size < 0 || st.st_size as u64 > max_bytes as u64 {
                return Err(err("workspace file size limit exceeded"));
            }
            // Reopen the pinned inode through procfs. The generated fd path cannot be
            // influenced by the workspace; fail closed if procfs is unavailable.
            let proc_path = CString::new(format!("/proc/self/fd/{}", pinned.as_raw_fd()))
                .map_err(|_| err("invalid pinned workspace descriptor"))?;
            let readable = unsafe {
                libc::open(
                    proc_path.as_ptr(),
                    libc::O_RDONLY | libc::O_CLOEXEC | libc::O_NONBLOCK,
                )
            };
            if readable < 0 {
                return Err(err("cannot reopen validated workspace file"));
            }
            let filefd = unsafe { OwnedFd::from_raw_fd(readable) };
            let mut opened: libc::stat = unsafe { std::mem::zeroed() };
            if unsafe { libc::fstat(filefd.as_raw_fd(), &mut opened) } != 0
                || opened.st_mode & libc::S_IFMT != libc::S_IFREG
                || opened.st_dev != st.st_dev
                || opened.st_ino != st.st_ino
            {
                return Err(err("validated workspace file changed during open"));
            }
            let file = unsafe { File::from_raw_fd(filefd.as_raw_fd()) };
            let _ = std::mem::ManuallyDrop::new(filefd);
            let mut data = Vec::with_capacity(st.st_size as usize);
            file.take(max_bytes as u64 + 1)
                .read_to_end(&mut data)
                .map_err(|_| err("workspace file read failed"))?;
            if data.len() > max_bytes as usize {
                return Err(err("workspace file size limit exceeded"));
            }
            Ok(data.into())
        }
    }
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
compile_error!("native workspace backend is supported only on Windows and Linux");

#[napi]
pub fn workspace_abi_version() -> u32 {
    2
}

#[napi]
pub fn agent_process_abi_version() -> u32 {
    2
}

#[napi]
pub struct WorkspaceRoot {
    inner: platform::SecureRoot,
}

#[napi]
impl WorkspaceRoot {
    #[napi(constructor)]
    pub fn new(root: String, expected_device: String, expected_inode: String) -> Result<Self> {
        let expected_device = expected_device
            .parse::<u64>()
            .map_err(|_| Error::from_reason("invalid workspace device identity"))?;
        let expected_inode = expected_inode
            .parse::<u64>()
            .map_err(|_| Error::from_reason("invalid workspace file identity"))?;
        Ok(Self {
            inner: platform::SecureRoot::open(&root, expected_device, expected_inode)?,
        })
    }

    #[napi]
    pub fn list(&self, relative: String, max_entries: u32) -> Result<Vec<DirectoryEntry>> {
        self.inner.list(&relative, max_entries)
    }

    #[napi]
    pub fn read(&self, relative: String, max_bytes: u32) -> Result<Buffer> {
        self.inner.read(&relative, max_bytes)
    }
}
