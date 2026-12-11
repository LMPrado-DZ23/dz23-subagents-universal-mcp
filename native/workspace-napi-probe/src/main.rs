#![cfg(windows)]

#[path = "../../workspace-napi/src/nt_open.rs"]
mod nt_open;

use std::{
    ffi::OsStr,
    os::windows::ffi::OsStrExt,
    path::Path,
    ptr,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};
use windows_sys::Win32::{
    Foundation::{HANDLE, INVALID_HANDLE_VALUE},
    Storage::FileSystem::{
        CreateFileW, FileAttributeTagInfo, FileIdBothDirectoryInfo, GetFileInformationByHandleEx,
        ReadFile, FILE_ATTRIBUTE_TAG_INFO, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT, FILE_ID_BOTH_DIR_INFO, FILE_LIST_DIRECTORY,
        FILE_READ_ATTRIBUTES, FILE_SHARE_DELETE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    },
};

fn wide(path: &OsStr) -> Vec<u16> {
    path.encode_wide().chain(Some(0)).collect()
}

fn has_entry(handle: HANDLE, wanted: &str) -> Result<bool, String> {
    let mut tag = FILE_ATTRIBUTE_TAG_INFO::default();
    let ok = unsafe {
        GetFileInformationByHandleEx(
            handle,
            FileAttributeTagInfo,
            &mut tag as *mut _ as _,
            std::mem::size_of_val(&tag) as u32,
        )
    };
    if ok == 0 || tag.ReparseTag != 0 {
        return Err("directory handle is unavailable or reparsed".to_owned());
    }
    let mut buffer = vec![0u64; 8192];
    let ok = unsafe {
        GetFileInformationByHandleEx(
            handle,
            FileIdBothDirectoryInfo,
            buffer.as_mut_ptr() as _,
            (buffer.len() * std::mem::size_of::<u64>()) as u32,
        )
    };
    if ok == 0 {
        return Err(format!(
            "directory enumeration failed: {}",
            std::io::Error::last_os_error()
        ));
    }
    let mut offset = 0usize;
    loop {
        let entry = unsafe {
            &*((buffer.as_ptr() as *const u8).add(offset) as *const FILE_ID_BOTH_DIR_INFO)
        };
        let units = entry.FileNameLength as usize / 2;
        let name = String::from_utf16_lossy(unsafe {
            std::slice::from_raw_parts(entry.FileName.as_ptr(), units)
        });
        if name == wanted {
            return Ok(true);
        }
        if entry.NextEntryOffset == 0 {
            return Ok(false);
        }
        offset += entry.NextEntryOffset as usize;
    }
}

fn retry_rename(from: &Path, to: &Path) -> bool {
    for _ in 0..200 {
        if std::fs::rename(from, to).is_ok() {
            return true;
        }
        thread::sleep(Duration::from_micros(100));
    }
    false
}

fn run(root: &Path, expect_hardlink: bool) -> Result<(), String> {
    let root_wide = wide(root.as_os_str());
    let root_handle = unsafe {
        CreateFileW(
            root_wide.as_ptr(),
            FILE_LIST_DIRECTORY | FILE_READ_ATTRIBUTES,
            FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
            ptr::null(),
            OPEN_EXISTING,
            FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT,
            ptr::null_mut(),
        )
    };
    if root_handle == INVALID_HANDLE_VALUE {
        return Err(format!(
            "open fixture root failed: {}",
            std::io::Error::last_os_error()
        ));
    }
    let root_guard = unsafe { nt_open::Handle::from_raw(root_handle) };

    let normal = nt_open::open_relative(root_guard.raw(), "inside", true)?;
    assert!(has_entry(normal.raw(), "inside-marker.txt")?);
    drop(normal);
    if expect_hardlink {
        if let Ok(linked_file) = nt_open::open_relative(root_guard.raw(), "plain.txt", false) {
            drop(linked_file);
            return Err("hardlinked file unexpectedly opened".to_owned());
        }
        println!("hardlink_denied=PASS");
    } else {
        let normal_file = nt_open::open_relative(root_guard.raw(), "plain.txt", false)?;
        let mut bytes = [0u8; 64];
        let mut read = 0u32;
        let ok = unsafe {
            ReadFile(
                normal_file.raw(),
                bytes.as_mut_ptr(),
                bytes.len() as u32,
                &mut read,
                ptr::null_mut(),
            )
        };
        if ok == 0 || &bytes[..read as usize] != b"inside-file-marker" {
            return Err("regular file open/read check failed".to_owned());
        }
        drop(normal_file);
        println!("regular_file_read=PASS");
    }

    let reparse_result = nt_open::open_relative(root_guard.raw(), "flip", true);
    if reparse_result.is_ok() {
        return Err("junction unexpectedly opened".to_owned());
    }
    let junction_error = match reparse_result {
        Err(error) => error,
        Ok(_) => return Err("junction unexpectedly opened".to_owned()),
    };
    println!("normal_directory=PASS junction_denied=PASS reason={junction_error}");

    let root_string = root.to_string_lossy().into_owned();
    let started = Arc::new(AtomicBool::new(false));
    let toggles = Arc::new(AtomicUsize::new(0));
    let toggle_started = started.clone();
    let toggle_count = toggles.clone();
    let toggler = thread::spawn(move || {
        let root = Path::new(&root_string);
        let flip = root.join("flip");
        let inside = root.join("inside");
        let linkhold = root.join("linkhold");
        let insidehold = root.join("insidehold");
        toggle_started.store(true, Ordering::Release);
        for _ in 0..300 {
            if !retry_rename(&flip, &linkhold) {
                continue;
            }
            if std::fs::rename(&inside, &flip).is_err() {
                let _ = std::fs::rename(&linkhold, &flip);
                continue;
            }
            thread::sleep(Duration::from_micros(500));
            let moved = retry_rename(&flip, &insidehold);
            let _ = std::fs::rename(&linkhold, &flip);
            if moved {
                let _ = std::fs::rename(&insidehold, &inside);
                toggle_count.fetch_add(1, Ordering::Relaxed);
            }
        }
    });

    while !started.load(Ordering::Acquire) {
        thread::yield_now();
    }
    let mut opened = 0usize;
    let mut denied = 0usize;
    let mut outside_leaks = 0usize;
    let mut inside_reads = 0usize;
    for _ in 0..20_000 {
        match nt_open::open_relative(root_guard.raw(), "flip", true) {
            Ok(dir) => {
                opened += 1;
                if nt_open::open_relative(dir.raw(), "outside-secret.txt", false).is_ok() {
                    outside_leaks += 1;
                }
                if nt_open::open_relative(dir.raw(), "inside-marker.txt", false).is_ok() {
                    inside_reads += 1;
                }
            }
            Err(_) => denied += 1,
        }
    }
    toggler
        .join()
        .map_err(|_| "rename toggler panicked".to_owned())?;
    let toggle_count = toggles.load(Ordering::Relaxed);
    println!(
        "race_attempts=20000 opened={opened} denied={denied} toggles={toggle_count} inside_handles={inside_reads} outside_leaks={outside_leaks}"
    );
    if toggle_count == 0 || outside_leaks != 0 || opened + denied != 20_000 {
        return Err("race probe acceptance assertion failed".to_owned());
    }
    Ok(())
}

fn main() {
    let Some(root) = std::env::args_os().nth(1) else {
        eprintln!("usage: dz23-workspace-napi-probe <fixture-root> [hardlink]");
        std::process::exit(2);
    };
    let expect_hardlink = std::env::args().nth(2).as_deref() == Some("hardlink");
    if let Err(error) = run(Path::new(&root), expect_hardlink) {
        eprintln!("probe failed: {error}");
        std::process::exit(1);
    }
}
