use std::ptr;
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE},
    Storage::FileSystem::{
        FileAttributeTagInfo, FileStandardInfo, GetFileInformationByHandleEx, GetFileType,
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_ATTRIBUTE_TAG_INFO, FILE_LIST_DIRECTORY,
        FILE_READ_ATTRIBUTES, FILE_READ_DATA, FILE_SHARE_READ, FILE_SHARE_WRITE,
        FILE_STANDARD_INFO, FILE_TYPE_DISK,
    },
};

const OBJ_CASE_INSENSITIVE: u32 = 0x40;
const OBJ_DONT_REPARSE: u32 = 0x1000;
const FILE_OPEN: u32 = 1;
const FILE_DIRECTORY_FILE: u32 = 1;
const FILE_NON_DIRECTORY_FILE: u32 = 0x40;
const FILE_SYNCHRONOUS_IO_NONALERT: u32 = 0x20;

#[repr(C)]
struct UnicodeString {
    length: u16,
    maximum_length: u16,
    buffer: *mut u16,
}
#[repr(C)]
struct ObjectAttributes {
    length: u32,
    root_directory: HANDLE,
    object_name: *mut UnicodeString,
    attributes: u32,
    security_descriptor: *mut std::ffi::c_void,
    security_qos: *mut std::ffi::c_void,
}
#[repr(C)]
union IoStatusValue {
    status: i32,
    pointer: *mut std::ffi::c_void,
}
#[repr(C)]
struct IoStatusBlock {
    value: IoStatusValue,
    information: usize,
}
#[link(name = "ntdll")]
extern "system" {
    fn NtCreateFile(
        file_handle: *mut HANDLE,
        desired_access: u32,
        object_attributes: *mut ObjectAttributes,
        io_status_block: *mut IoStatusBlock,
        allocation_size: *mut i64,
        file_attributes: u32,
        share_access: u32,
        create_disposition: u32,
        create_options: u32,
        ea_buffer: *mut std::ffi::c_void,
        ea_length: u32,
    ) -> i32;
}

pub struct Handle(HANDLE);

impl Handle {
    pub unsafe fn from_raw(raw: HANDLE) -> Self {
        Self(raw)
    }

    pub fn raw(&self) -> HANDLE {
        self.0
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            CloseHandle(self.0);
        }
    }
}

fn query<T: Default>(handle: HANDLE, class: i32) -> Result<T, String> {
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
        return Err(format!(
            "GetFileInformationByHandleEx failed: {}",
            std::io::Error::last_os_error()
        ));
    }
    Ok(value)
}

/// Open exactly one name relative to a held directory handle, refusing any
/// reparse point encountered while the kernel parses that component.
pub fn open_relative(parent: HANDLE, component: &str, directory: bool) -> Result<Handle, String> {
    if component.is_empty()
        || component.contains(['\\', '/', '\0'])
        || component == "."
        || component == ".."
    {
        return Err("single safe path component required".to_owned());
    }
    let mut name: Vec<u16> = component.encode_utf16().collect();
    let byte_len = name
        .len()
        .checked_mul(2)
        .filter(|length| *length <= u16::MAX as usize)
        .ok_or_else(|| "path component is too long".to_owned())? as u16;
    let mut unicode_name = UnicodeString {
        length: byte_len,
        maximum_length: byte_len,
        buffer: name.as_mut_ptr(),
    };
    let mut attributes = ObjectAttributes {
        length: std::mem::size_of::<ObjectAttributes>() as u32,
        root_directory: parent,
        object_name: &mut unicode_name,
        attributes: OBJ_CASE_INSENSITIVE | OBJ_DONT_REPARSE,
        security_descriptor: ptr::null_mut(),
        security_qos: ptr::null_mut(),
    };
    let mut io_status = IoStatusBlock {
        value: IoStatusValue { status: 0 },
        information: 0,
    };
    let desired = FILE_READ_ATTRIBUTES
        | 0x0010_0000 // SYNCHRONIZE
        | if directory {
            FILE_LIST_DIRECTORY
        } else {
            FILE_READ_DATA
        };
    let share = if directory {
        FILE_SHARE_READ | FILE_SHARE_WRITE
    } else {
        FILE_SHARE_READ
    };
    let options = FILE_SYNCHRONOUS_IO_NONALERT
        | if directory {
            FILE_DIRECTORY_FILE
        } else {
            FILE_NON_DIRECTORY_FILE
        };
    let mut handle = ptr::null_mut();
    let status = unsafe {
        NtCreateFile(
            &mut handle,
            desired,
            &mut attributes,
            &mut io_status,
            ptr::null_mut(),
            0,
            share,
            FILE_OPEN,
            options,
            ptr::null_mut(),
            0,
        )
    };
    if status < 0 {
        return Err(format!(
            "relative no-reparse open failed: 0x{:08x}",
            status as u32
        ));
    }
    let handle = Handle(handle);
    let tag: FILE_ATTRIBUTE_TAG_INFO = query(handle.raw(), FileAttributeTagInfo)?;
    if tag.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT != 0 {
        return Err("reparse point denied".to_owned());
    }
    let standard: FILE_STANDARD_INFO = query(handle.raw(), FileStandardInfo)?;
    if directory != standard.Directory {
        return Err("workspace entry type changed".to_owned());
    }
    if unsafe { GetFileType(handle.raw()) } != FILE_TYPE_DISK {
        return Err("only disk files and directories are allowed".to_owned());
    }
    if !directory && standard.NumberOfLinks != 1 {
        return Err("hardlinked files denied".to_owned());
    }
    Ok(handle)
}
