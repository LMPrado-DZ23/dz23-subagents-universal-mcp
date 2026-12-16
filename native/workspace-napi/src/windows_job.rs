//! Windows Job Object process containment with an asynchronous N-API bridge.

#[cfg(any(windows, test))]
use std::collections::HashMap;

#[cfg(any(windows, test))]
const MAX_COMMAND_LINE_UNITS: usize = 32_766;
#[cfg(windows)]
const MAX_START_TIMEOUT_MS: u32 = 60_000;
#[cfg(any(windows, test))]
const START_CLEANUP_TIMEOUT: std::time::Duration = std::time::Duration::from_millis(500);

#[cfg(any(windows, test))]
fn cleanup_confirmed_before_deadline(
    deadline: std::time::Instant,
    mut terminate: impl FnMut() -> bool,
    mut active_processes: impl FnMut() -> Option<u32>,
) -> bool {
    loop {
        let terminate_ok = terminate();
        if cleanup_observation(terminate_ok, active_processes()) {
            return true;
        }
        let now = std::time::Instant::now();
        if now >= deadline {
            return false;
        }
        std::thread::sleep((deadline - now).min(std::time::Duration::from_millis(20)));
    }
}

#[cfg(any(windows, test))]
fn cleanup_observation(terminate_succeeded: bool, active_processes: Option<u32>) -> bool {
    terminate_succeeded && active_processes == Some(0)
}

#[cfg(any(windows, test))]
fn expected_streams_after_startup_failure(started_readers: usize) -> usize {
    started_readers.min(2)
}

#[cfg(any(windows, test))]
fn startup_can_resume(
    supervisor_started: bool,
    writer_started: bool,
    readers_started: usize,
) -> bool {
    supervisor_started && writer_started && readers_started == 2
}

#[cfg(any(windows, test))]
fn deadline_failure_action(attempts: u8) -> DeadlineFailureAction {
    if attempts >= 3 {
        DeadlineFailureAction::CloseJobAndReportUnconfirmed
    } else {
        DeadlineFailureAction::Retry
    }
}

#[cfg(any(windows, test))]
fn deadline_confirmation_expired(
    now: std::time::Instant,
    grace_deadline: Option<std::time::Instant>,
) -> bool {
    grace_deadline.is_some_and(|deadline| now >= deadline)
}

#[cfg(any(windows, test))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DeadlineFailureAction {
    Retry,
    CloseJobAndReportUnconfirmed,
}

#[cfg(any(windows, test))]
fn write_submission_allowed(write_closed: bool, disposed: bool) -> bool {
    !write_closed && !disposed
}

#[cfg(any(windows, test))]
fn close_write_submissions(
    write_closed: &std::sync::atomic::AtomicBool,
    write_gate: &std::sync::Mutex<()>,
) -> Option<bool> {
    let _gate = write_gate.lock().ok()?;
    Some(write_closed.swap(true, std::sync::atomic::Ordering::AcqRel))
}

#[cfg(test)]
fn restore_write_submissions(
    write_closed: &std::sync::atomic::AtomicBool,
    write_gate: &std::sync::Mutex<()>,
    was_closed: bool,
) {
    if let Ok(_gate) = write_gate.lock() {
        write_closed.store(was_closed, std::sync::atomic::Ordering::Release);
    }
}

#[cfg(any(windows, test))]
fn settle_pending<T, U>(
    roots: &mut Vec<T>,
    cleanups: &mut Vec<U>,
    root_error: &'static str,
    cleanup_error: &'static str,
) -> (Vec<(T, &'static str)>, Vec<(U, &'static str)>) {
    let root_results = roots.drain(..).map(|waiter| (waiter, root_error)).collect();
    let cleanup_results = cleanups
        .drain(..)
        .map(|waiter| (waiter, cleanup_error))
        .collect();
    (root_results, cleanup_results)
}

#[cfg(any(windows, test))]
fn drain_with_error<T>(items: &mut Vec<T>, code: &'static str) -> Vec<(T, &'static str)> {
    items.drain(..).map(|item| (item, code)).collect()
}

#[cfg(test)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FailureState {
    Active,
    TerminationRequested,
    ConfirmedEmpty,
    Unconfirmed,
    Disposed,
}

#[cfg(test)]
impl FailureState {
    fn after_terminate(self, api_succeeded: bool, active_processes: Option<u32>) -> Self {
        if self == Self::Disposed {
            return Self::Disposed;
        }
        if !api_succeeded {
            return Self::Unconfirmed;
        }
        match active_processes {
            Some(0) => Self::ConfirmedEmpty,
            Some(_) => Self::TerminationRequested,
            None => Self::Unconfirmed,
        }
    }
}

#[cfg(any(windows, test))]
fn validate_entries(
    command: &str,
    cwd: &str,
    args: &[String],
    env: &HashMap<String, String>,
) -> Result<(), &'static str> {
    if command.is_empty() || cwd.is_empty() || command.contains('\0') || cwd.contains('\0') {
        return Err("INVALID_PROCESS_OPTIONS");
    }
    if args.iter().any(|arg| arg.contains('\0')) {
        return Err("INVALID_ARGUMENT");
    }
    let mut normalized_keys = std::collections::HashSet::new();
    for (key, value) in env {
        if key.is_empty() || key.contains('\0') || key.contains('=') || value.contains('\0') {
            return Err("INVALID_ENVIRONMENT");
        }
        if !key.is_ascii() {
            return Err("NON_ASCII_ENVIRONMENT_KEY_UNSUPPORTED");
        }
        if !normalized_keys.insert(key.to_ascii_lowercase()) {
            return Err("DUPLICATE_ENVIRONMENT_KEY");
        }
    }
    Ok(())
}

#[cfg(any(windows, test))]
fn quote_windows_arg(arg: &str) -> String {
    if !arg.is_empty() && !arg.chars().any(|c| c.is_whitespace() || c == '"') {
        return arg.to_owned();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('"');
    let mut slashes = 0usize;
    for ch in arg.chars() {
        match ch {
            '\\' => slashes += 1,
            '"' => {
                out.extend(std::iter::repeat('\\').take(slashes * 2 + 1));
                out.push('"');
                slashes = 0;
            }
            _ => {
                out.extend(std::iter::repeat('\\').take(slashes));
                slashes = 0;
                out.push(ch);
            }
        }
    }
    // Backslashes immediately before the closing quote must be doubled.
    out.extend(std::iter::repeat('\\').take(slashes * 2));
    out.push('"');
    out
}

#[cfg(any(windows, test))]
fn command_line(command: &str, args: &[String]) -> Result<Vec<u16>, &'static str> {
    let mut parts = Vec::with_capacity(args.len() + 1);
    parts.push(quote_windows_arg(command));
    parts.extend(args.iter().map(|arg| quote_windows_arg(arg)));
    let text = parts.join(" ");
    if text.contains('\0') {
        return Err("INVALID_ARGUMENT");
    }
    let mut wide: Vec<u16> = text.encode_utf16().collect();
    if wide.len() >= MAX_COMMAND_LINE_UNITS {
        return Err("COMMAND_LINE_TOO_LONG");
    }
    wide.push(0);
    Ok(wide)
}

#[cfg(any(windows, test))]
fn environment_block(env: &HashMap<String, String>) -> Result<Vec<u16>, &'static str> {
    let mut items: Vec<_> = env.iter().collect();
    items.sort_by(|(a, _), (b, _)| a.to_ascii_lowercase().cmp(&b.to_ascii_lowercase()));
    let mut wide = Vec::new();
    for (key, value) in items {
        if key.is_empty() || key.contains('=') || key.contains('\0') || value.contains('\0') {
            return Err("INVALID_ENVIRONMENT");
        }
        if !key.is_ascii() {
            return Err("NON_ASCII_ENVIRONMENT_KEY_UNSUPPORTED");
        }
        wide.extend(format!("{key}={value}").encode_utf16());
        wide.push(0);
    }
    // Windows requires an empty environment block to be double-NUL terminated.
    wide.push(0);
    if env.is_empty() {
        wide.push(0);
    }
    Ok(wide)
}

#[cfg(windows)]
mod win {
    use super::*;
    use napi::{
        bindgen_prelude::{
            FnArgs, FromNapiValue, Function, JsObjectValue, JsValue, Object, PromiseRaw,
            ToNapiValue, Unknown,
        },
        threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode},
        Env, JsDeferred, Status,
    };
    use napi_derive::napi;
    use std::{
        ffi::OsStr,
        io::{Read, Write},
        mem::{size_of, zeroed},
        os::windows::{ffi::OsStrExt, io::FromRawHandle},
        path::Path,
        ptr::{null, null_mut},
        sync::{
            atomic::{AtomicBool, AtomicUsize, Ordering},
            mpsc::{sync_channel, Receiver, SyncSender, TrySendError},
            Arc, Mutex,
        },
        thread,
        time::{Duration, Instant},
    };
    use windows_sys::Win32::{
        Foundation::{
            CloseHandle, GetLastError, SetHandleInformation, HANDLE, HANDLE_FLAG_INHERIT,
            WAIT_OBJECT_0, WAIT_TIMEOUT,
        },
        Security::SECURITY_ATTRIBUTES,
        System::{
            JobObjects::{
                CreateJobObjectW, JobObjectBasicAccountingInformation,
                JobObjectExtendedLimitInformation, QueryInformationJobObject,
                SetInformationJobObject, TerminateJobObject,
                JOBOBJECT_BASIC_ACCOUNTING_INFORMATION, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
                JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            },
            Pipes::CreatePipe,
            Threading::{
                CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess,
                InitializeProcThreadAttributeList, ResumeThread, UpdateProcThreadAttribute,
                WaitForSingleObject, CREATE_NO_WINDOW, CREATE_SUSPENDED,
                CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, PROCESS_INFORMATION,
                PROC_THREAD_ATTRIBUTE_HANDLE_LIST, PROC_THREAD_ATTRIBUTE_JOB_LIST,
                STARTF_USESTDHANDLES, STARTUPINFOEXW,
            },
        },
    };

    const EVENT_QUEUE_SIZE: usize = 32;
    const DATA_EVENT_LIMIT: usize = 30;
    const EVENT_CHUNK_SIZE: usize = 16 * 1024;
    const CONTROL_QUEUE_SIZE: usize = 64;
    const WRITE_QUEUE_SIZE: usize = 16;
    const MAX_STDIN_WRITE: usize = 64 * 1024;
    const DEFAULT_OUTPUT_LIMIT: u32 = 4 * 1024 * 1024;
    const MAX_OUTPUT_LIMIT: u32 = 256 * 1024 * 1024;
    const DEFAULT_PROCESS_DEADLINE_MS: u32 = 10 * 60 * 1000;
    const MAX_PROCESS_DEADLINE_MS: u32 = 24 * 60 * 60 * 1000;
    const MAX_API_TIMEOUT_MS: u32 = 60_000;
    const DEFAULT_DISPOSE_TIMEOUT_MS: u32 = 30_000;

    type Resolver<T> = Box<dyn FnOnce(Env) -> napi::Result<T> + Send>;
    type Deferred<T> = JsDeferred<T, Resolver<T>>;
    type Slot<T> = Arc<std::sync::Mutex<Option<Result<T, &'static str>>>>;
    type EventTsfn = ThreadsafeFunction<
        EventEnvelope,
        Unknown<'static>,
        FnArgs<(Unknown<'static>,)>,
        Status,
        true,
        false,
        EVENT_QUEUE_SIZE,
    >;

    #[napi(object)]
    pub struct WindowsJobStartOptions {
        pub command: String,
        pub args: Vec<String>,
        pub cwd: String,
        pub env: HashMap<String, String>,
        pub max_stdout_bytes: Option<u32>,
        pub max_stderr_bytes: Option<u32>,
        pub start_timeout_ms: Option<u32>,
        pub deadline_ms: Option<u32>,
    }

    #[napi(object)]
    pub struct RootExitResult {
        pub code: u32,
        pub signal: Option<String>,
    }

    #[napi(object)]
    pub struct TerminationResult {
        pub confirmed: bool,
        pub active_processes: u32,
    }

    fn make_deferred<T: ToNapiValue + Send + 'static>(
        env: &Env,
    ) -> napi::Result<(Deferred<T>, PromiseRaw<'static, T>, Slot<T>)> {
        let slot: Slot<T> = Arc::new(std::sync::Mutex::new(None));
        let (deferred, promise_object) = env.create_deferred()?;
        let promise = PromiseRaw::new(env.raw(), promise_object.raw());
        Ok((deferred, promise, slot))
    }

    fn resolve<T: ToNapiValue + Send + 'static>(deferred: Deferred<T>, slot: Slot<T>, value: T) {
        if let Ok(mut guard) = slot.lock() {
            *guard = Some(Ok(value));
        }
        deferred.resolve(Box::new(move |_| {
            slot.lock()
                .map_err(|_| napi::Error::from_reason("PROMISE_STATE_FAILED"))?
                .take()
                .unwrap_or(Err("PROMISE_STATE_MISSING"))
                .map_err(napi::Error::from_reason)
        }));
    }

    fn reject<T: ToNapiValue + Send + 'static>(deferred: Deferred<T>, code: &'static str) {
        deferred.reject(napi::Error::from_reason(code));
    }

    struct OwnedHandle(HANDLE);
    unsafe impl Send for OwnedHandle {}
    impl OwnedHandle {
        fn raw(&self) -> HANDLE {
            self.0
        }
        unsafe fn from_raw(raw: HANDLE) -> Self {
            Self(raw)
        }
        fn into_file(self) -> std::fs::File {
            let raw = self.0;
            std::mem::forget(self);
            unsafe { std::fs::File::from_raw_handle(raw as _) }
        }
    }
    impl Drop for OwnedHandle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CloseHandle(self.0) };
                self.0 = null_mut();
            }
        }
    }

    struct AttributeList {
        storage: Vec<usize>,
        initialized: bool,
    }
    impl AttributeList {
        fn new(count: u32) -> Result<Self, &'static str> {
            let mut bytes = 0usize;
            unsafe { InitializeProcThreadAttributeList(null_mut(), count, 0, &mut bytes) };
            if bytes == 0 {
                return Err("UNSUPPORTED_JOB_POLICY");
            }
            let words = (bytes + size_of::<usize>() - 1) / size_of::<usize>();
            let mut storage = Self {
                storage: vec![0; words],
                initialized: false,
            };
            if unsafe { InitializeProcThreadAttributeList(storage.ptr(), count, 0, &mut bytes) }
                == 0
            {
                return Err("UNSUPPORTED_JOB_POLICY");
            }
            storage.initialized = true;
            Ok(storage)
        }
        fn ptr(&mut self) -> windows_sys::Win32::System::Threading::LPPROC_THREAD_ATTRIBUTE_LIST {
            self.storage.as_mut_ptr().cast()
        }
    }
    impl Drop for AttributeList {
        fn drop(&mut self) {
            if self.initialized {
                unsafe { DeleteProcThreadAttributeList(self.ptr()) };
            }
        }
    }

    fn wide_os(value: &OsStr) -> Vec<u16> {
        value.encode_wide().chain(Some(0)).collect()
    }
    fn unsupported_win_error(code: u32) -> bool {
        matches!(code, 5 | 50 | 87 | 1314 | 1450 | 170 | 1816)
    }
    fn create_pipe(
        attrs: &mut SECURITY_ATTRIBUTES,
    ) -> Result<(OwnedHandle, OwnedHandle), &'static str> {
        let (mut read, mut write) = (null_mut(), null_mut());
        if unsafe { CreatePipe(&mut read, &mut write, attrs, 0) } == 0 {
            return Err("PIPE_CREATE_FAILED");
        }
        Ok((unsafe { OwnedHandle::from_raw(read) }, unsafe {
            OwnedHandle::from_raw(write)
        }))
    }
    fn size_of_val<T>(value: &T) -> usize {
        std::mem::size_of_val(value)
    }

    struct RawProcess {
        job: OwnedHandle,
        process: OwnedHandle,
        primary_thread: OwnedHandle,
        pid: u32,
        stdin: std::fs::File,
        stdout: std::fs::File,
        stderr: std::fs::File,
    }

    fn create_process(
        options: WindowsJobStartOptions,
        start_deadline: Instant,
    ) -> Result<RawProcess, &'static str> {
        validate_entries(&options.command, &options.cwd, &options.args, &options.env)?;
        if !Path::new(&options.command).is_absolute() || !Path::new(&options.cwd).is_absolute() {
            return Err("ABSOLUTE_PATH_REQUIRED");
        }
        let mut command = command_line(&options.command, &options.args)?;
        let mut cwd = wide_os(OsStr::new(&options.cwd));
        let mut env = environment_block(&options.env)?;

        let mut job_attrs = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: null_mut(),
            bInheritHandle: 0,
        };
        let job = unsafe { CreateJobObjectW(&mut job_attrs, null()) };
        if job.is_null() {
            return Err("JOB_CREATE_FAILED");
        }
        let job = unsafe { OwnedHandle::from_raw(job) };
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { zeroed() };
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if unsafe {
            SetInformationJobObject(
                job.raw(),
                JobObjectExtendedLimitInformation,
                (&limits as *const _) as _,
                size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            )
        } == 0
        {
            return Err("UNSUPPORTED_JOB_POLICY");
        }

        let mut pipe_attrs = SECURITY_ATTRIBUTES {
            nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
            lpSecurityDescriptor: null_mut(),
            bInheritHandle: 1,
        };
        let (child_stdin, stdin_parent) = create_pipe(&mut pipe_attrs)?;
        let (stdout_parent, child_stdout) = create_pipe(&mut pipe_attrs)?;
        let (stderr_parent, child_stderr) = create_pipe(&mut pipe_attrs)?;
        for parent in [&stdin_parent, &stdout_parent, &stderr_parent] {
            if unsafe { SetHandleInformation(parent.raw(), HANDLE_FLAG_INHERIT, 0) } == 0 {
                return Err("PIPE_SETUP_FAILED");
            }
        }

        let mut attrs = AttributeList::new(2)?;
        let jobs = [job.raw()];
        let inherited = [child_stdin.raw(), child_stdout.raw(), child_stderr.raw()];
        let attr_job = unsafe {
            UpdateProcThreadAttribute(
                attrs.ptr(),
                0,
                PROC_THREAD_ATTRIBUTE_JOB_LIST as usize,
                jobs.as_ptr().cast(),
                size_of_val(&jobs),
                null_mut(),
                null_mut(),
            )
        };
        let attr_handles = unsafe {
            UpdateProcThreadAttribute(
                attrs.ptr(),
                0,
                PROC_THREAD_ATTRIBUTE_HANDLE_LIST as usize,
                inherited.as_ptr().cast(),
                size_of_val(&inherited),
                null_mut(),
                null_mut(),
            )
        };
        if attr_job == 0 || attr_handles == 0 {
            return Err("UNSUPPORTED_JOB_POLICY");
        }

        let mut startup: STARTUPINFOEXW = unsafe { zeroed() };
        startup.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = child_stdin.raw();
        startup.StartupInfo.hStdOutput = child_stdout.raw();
        startup.StartupInfo.hStdError = child_stderr.raw();
        startup.lpAttributeList = attrs.ptr();
        let application = wide_os(OsStr::new(&options.command));
        let mut info: PROCESS_INFORMATION = unsafe { zeroed() };
        if Instant::now() >= start_deadline {
            return Err("START_TIMEOUT");
        }
        let created = unsafe {
            CreateProcessW(
                application.as_ptr(),
                command.as_mut_ptr(),
                null(),
                null(),
                1,
                EXTENDED_STARTUPINFO_PRESENT
                    | CREATE_UNICODE_ENVIRONMENT
                    | CREATE_NO_WINDOW
                    | CREATE_SUSPENDED,
                env.as_mut_ptr().cast(),
                cwd.as_mut_ptr(),
                (&startup as *const STARTUPINFOEXW).cast(),
                &mut info,
            )
        };
        if created == 0 {
            let code = unsafe { GetLastError() };
            return Err(if unsupported_win_error(code) {
                "UNSUPPORTED_JOB_POLICY"
            } else {
                "PROCESS_CREATE_FAILED"
            });
        }
        // Membership is atomic: this process was born in the job. No fallback.
        drop(child_stdin);
        drop(child_stdout);
        drop(child_stderr);
        Ok(RawProcess {
            job,
            process: unsafe { OwnedHandle::from_raw(info.hProcess) },
            primary_thread: unsafe { OwnedHandle::from_raw(info.hThread) },
            pid: info.dwProcessId,
            stdin: stdin_parent.into_file(),
            stdout: stdout_parent.into_file(),
            stderr: stderr_parent.into_file(),
        })
    }

    enum NativeEvent {
        Data { kind: &'static str, bytes: Vec<u8> },
        Error(&'static str),
        Exit(u32),
    }
    struct EventEnvelope {
        event: NativeEvent,
        data_permit: bool,
        permits: Arc<AtomicUsize>,
        pending_data: Arc<AtomicUsize>,
    }
    fn to_js_event(env: Env, envelope: EventEnvelope) -> napi::Result<Unknown<'static>> {
        let pending_data = envelope.data_permit.then(|| envelope.pending_data.clone());
        if envelope.data_permit {
            envelope.permits.fetch_sub(1, Ordering::AcqRel);
        }
        let mut object = Object::new(&env)?;
        match envelope.event {
            NativeEvent::Data { kind, bytes } => {
                object.set_named_property("type", kind)?;
                object.set_named_property("data", napi::bindgen_prelude::Buffer::from(bytes))?;
            }
            NativeEvent::Error(code) => {
                object.set_named_property("type", "error")?;
                object.set_named_property("code", code)?;
            }
            NativeEvent::Exit(code) => {
                object.set_named_property("type", "exit")?;
                object.set_named_property("code", code)?;
                object.set_named_property("signal", Option::<String>::None)?;
            }
        }
        if let Some(pending) = pending_data {
            pending.fetch_sub(1, Ordering::AcqRel);
        }
        let raw = object.raw();
        // SAFETY: this value is created in the TSFN callback's Env scope and is
        // immediately returned to JavaScript by the same callback. `Unknown`
        // is never retained after that callback returns.
        Ok(unsafe { Unknown::from_napi_value(env.raw(), raw)? })
    }

    #[derive(Clone)]
    struct ProcessControl {
        pid: u32,
        commands: SyncSender<ControlCommand>,
        writes: SyncSender<WriterCommand>,
        shutdown: Arc<AtomicBool>,
        disposed: Arc<AtomicBool>,
        write_closed: Arc<AtomicBool>,
        write_gate: Arc<Mutex<()>>,
    }
    impl Drop for ProcessControl {
        fn drop(&mut self) {
            self.shutdown.store(true, Ordering::Release);
        }
    }

    enum WriterCommand {
        Write(Vec<u8>, Deferred<()>, Slot<()>),
        Close(Deferred<()>, Slot<()>),
        Shutdown,
    }
    enum ControlCommand {
        WaitRoot(Instant, Deferred<RootExitResult>, Slot<RootExitResult>),
        Terminate(
            Instant,
            Deferred<TerminationResult>,
            Slot<TerminationResult>,
        ),
        Dispose(Instant, Deferred<()>, Slot<()>),
        StreamDrained,
        Failure(&'static str),
    }
    struct RootWaiter {
        deadline: Instant,
        deferred: Deferred<RootExitResult>,
        slot: Slot<RootExitResult>,
    }
    enum CleanupWaiter {
        Report {
            deadline: Instant,
            deferred: Deferred<TerminationResult>,
            slot: Slot<TerminationResult>,
        },
        Dispose {
            deadline: Instant,
            deferred: Deferred<()>,
            slot: Slot<()>,
        },
    }

    fn try_event(tsfn: &EventTsfn, envelope: EventEnvelope) -> Status {
        tsfn.call(Ok(envelope), ThreadsafeFunctionCallMode::NonBlocking)
    }
    fn event_envelope(
        event: NativeEvent,
        permits: &Arc<AtomicUsize>,
        pending_data: &Arc<AtomicUsize>,
        data_permit: bool,
    ) -> EventEnvelope {
        EventEnvelope {
            event,
            data_permit,
            permits: permits.clone(),
            pending_data: pending_data.clone(),
        }
    }
    fn emit_critical(
        tsfn: &EventTsfn,
        permits: &Arc<AtomicUsize>,
        pending_data: &Arc<AtomicUsize>,
        event: NativeEvent,
    ) -> bool {
        try_event(tsfn, event_envelope(event, permits, pending_data, false)) == Status::Ok
    }
    fn emit_data(
        tsfn: &EventTsfn,
        permits: &Arc<AtomicUsize>,
        pending_data: &Arc<AtomicUsize>,
        kind: &'static str,
        bytes: Vec<u8>,
    ) -> bool {
        let mut current = permits.load(Ordering::Acquire);
        let reserved = loop {
            if current >= DATA_EVENT_LIMIT {
                break false;
            }
            match permits.compare_exchange_weak(
                current,
                current + 1,
                Ordering::AcqRel,
                Ordering::Acquire,
            ) {
                Ok(_) => break true,
                Err(actual) => current = actual,
            }
        };
        if !reserved {
            return false;
        }
        pending_data.fetch_add(1, Ordering::AcqRel);
        let envelope = event_envelope(
            NativeEvent::Data { kind, bytes },
            permits,
            pending_data,
            true,
        );
        let status = try_event(tsfn, envelope);
        if status != Status::Ok {
            permits.fetch_sub(1, Ordering::AcqRel);
            pending_data.fetch_sub(1, Ordering::AcqRel);
        }
        status == Status::Ok
    }

    fn read_stream(
        mut file: std::fs::File,
        kind: &'static str,
        limit: u32,
        tsfn: Arc<EventTsfn>,
        permits: Arc<AtomicUsize>,
        pending_data: Arc<AtomicUsize>,
        tx: SyncSender<ControlCommand>,
    ) {
        let mut emitted = 0usize;
        let mut dropping = false;
        let mut buffer = vec![0u8; EVENT_CHUNK_SIZE];
        loop {
            match file.read(&mut buffer) {
                Ok(0) => break,
                Ok(n) => {
                    if dropping {
                        continue;
                    }
                    let remaining = (limit as usize).saturating_sub(emitted);
                    let take = remaining.min(n);
                    if take > 0 {
                        if emit_data(
                            &tsfn,
                            &permits,
                            &pending_data,
                            kind,
                            buffer[..take].to_vec(),
                        ) {
                            emitted += take;
                        } else {
                            dropping = true;
                            let _ = tx.send(ControlCommand::Failure("EVENT_QUEUE_OVERFLOW"));
                        }
                    }
                    if take < n {
                        dropping = true;
                        let _ = tx.send(ControlCommand::Failure("OUTPUT_LIMIT_EXCEEDED"));
                    }
                }
                Err(_) => {
                    let _ = tx.send(ControlCommand::Failure(if kind == "stdout" {
                        "STDOUT_READ_FAILED"
                    } else {
                        "STDERR_READ_FAILED"
                    }));
                    break;
                }
            }
        }
        let _ = tx.send(ControlCommand::StreamDrained);
    }

    fn writer_loop(file: std::fs::File, rx: Receiver<WriterCommand>) {
        let mut file = Some(file);
        while let Ok(command) = rx.recv() {
            match command {
                WriterCommand::Write(data, deferred, slot) => {
                    if let Some(pipe) = file.as_mut() {
                        if pipe.write_all(&data).is_ok() {
                            resolve(deferred, slot, ());
                        } else {
                            file.take();
                            reject(deferred, "STDIN_WRITE_FAILED");
                        }
                    } else {
                        reject(deferred, "STDIN_CLOSED");
                    }
                }
                WriterCommand::Close(deferred, slot) => {
                    file.take();
                    // A repeated close is harmless and resolves successfully.
                    resolve(deferred, slot, ());
                }
                WriterCommand::Shutdown => {
                    while let Ok(command) = rx.try_recv() {
                        match command {
                            WriterCommand::Write(_, deferred, _) => {
                                reject(deferred, "PROCESS_DISPOSED")
                            }
                            WriterCommand::Close(deferred, slot) => resolve(deferred, slot, ()),
                            WriterCommand::Shutdown => {}
                        }
                    }
                    return;
                }
            }
        }
    }

    fn active_processes(job: HANDLE) -> Option<u32> {
        let mut info: JOBOBJECT_BASIC_ACCOUNTING_INFORMATION = unsafe { zeroed() };
        let ok = unsafe {
            QueryInformationJobObject(
                job,
                JobObjectBasicAccountingInformation,
                (&mut info as *mut _) as _,
                size_of::<JOBOBJECT_BASIC_ACCOUNTING_INFORMATION>() as u32,
                null_mut(),
            )
        };
        (ok != 0).then_some(info.ActiveProcesses)
    }

    fn supervisor_loop(
        mut job: Option<OwnedHandle>,
        mut process: Option<OwnedHandle>,
        rx: Receiver<ControlCommand>,
        writer: SyncSender<WriterCommand>,
        shutdown: Arc<AtomicBool>,
        disposed: Arc<AtomicBool>,
        write_closed: Arc<AtomicBool>,
        write_gate: Arc<Mutex<()>>,
        actor_alive: Arc<AtomicBool>,
        tsfn: Arc<EventTsfn>,
        permits: Arc<AtomicUsize>,
        pending_data: Arc<AtomicUsize>,
        expected_streams: Arc<AtomicUsize>,
        process_deadline: Instant,
    ) {
        let mut root_code = None;
        let mut stream_count = 0u8;
        let mut root_waiters: Vec<RootWaiter> = Vec::new();
        let mut cleanup_waiters: Vec<CleanupWaiter> = Vec::new();
        let mut terminate_started = false;
        let mut confirmed_zero = false;
        let mut emitted_error = false;
        let mut emitted_exit = false;
        let mut deadline_triggered = false;
        let mut deadline_terminate_attempts = 0u8;
        let mut deadline_retry_at = Instant::now();
        let mut deadline_confirmation_deadline = None;
        let mut shutdown_requested = false;
        loop {
            if shutdown.load(Ordering::Acquire) && !shutdown_requested {
                shutdown_requested = true;
                let _ = close_write_submissions(&write_closed, &write_gate);
                if let Some(job_handle) = job.take() {
                    unsafe {
                        TerminateJobObject(job_handle.raw(), 1);
                    }
                    drop(job_handle); // kill-on-last-handle-close is the fail-closed path
                }
                process.take();
                let _ = writer.send(WriterCommand::Shutdown);
            }

            if !shutdown_requested && !confirmed_zero && Instant::now() >= process_deadline {
                deadline_triggered = true;
            }
            if deadline_triggered
                && !confirmed_zero
                && !terminate_started
                && Instant::now() >= deadline_retry_at
            {
                deadline_terminate_attempts = deadline_terminate_attempts.saturating_add(1);
                let requested = job.as_ref().is_some_and(
                    |job_handle| unsafe { TerminateJobObject(job_handle.raw(), 1) } != 0,
                );
                if requested {
                    terminate_started = true;
                    deadline_confirmation_deadline =
                        Some(Instant::now() + Duration::from_millis(500));
                    if !emitted_error {
                        emitted_error = true;
                        if !emit_critical(
                            &tsfn,
                            &permits,
                            &pending_data,
                            NativeEvent::Error("PROCESS_DEADLINE_EXCEEDED"),
                        ) {
                            shutdown.store(true, Ordering::Release);
                        }
                    }
                } else if deadline_failure_action(deadline_terminate_attempts)
                    == DeadlineFailureAction::CloseJobAndReportUnconfirmed
                {
                    // Closing the last Job handle invokes KILL_ON_JOB_CLOSE. Report
                    // uncertainty explicitly because termination cannot be proven.
                    let _ = close_write_submissions(&write_closed, &write_gate);
                    job.take();
                    process.take();
                    let _ = writer.send(WriterCommand::Shutdown);
                    if !emitted_error {
                        emitted_error = true;
                        let _ = emit_critical(
                            &tsfn,
                            &permits,
                            &pending_data,
                            NativeEvent::Error("PROCESS_DEADLINE_CLEANUP_UNCONFIRMED"),
                        );
                    }
                    shutdown_requested = true;
                    fail_pending_waiters(
                        &mut root_waiters,
                        &mut cleanup_waiters,
                        "PROCESS_DISPOSED",
                        "CLEANUP_UNCONFIRMED",
                    );
                } else {
                    deadline_retry_at = Instant::now() + Duration::from_millis(50);
                }
            }

            if deadline_triggered
                && terminate_started
                && deadline_confirmation_expired(Instant::now(), deadline_confirmation_deadline)
            {
                if let Some(handle) = job.take() {
                    drop(handle); // KILL_ON_JOB_CLOSE is best effort; accounting remains unconfirmed.
                }
                let _ = close_write_submissions(&write_closed, &write_gate);
                process.take();
                let _ = writer.send(WriterCommand::Shutdown);
                let _ = emit_critical(
                    &tsfn,
                    &permits,
                    &pending_data,
                    NativeEvent::Error("PROCESS_DEADLINE_CLEANUP_UNCONFIRMED"),
                );
                fail_pending_waiters(
                    &mut root_waiters,
                    &mut cleanup_waiters,
                    "PROCESS_DISPOSED",
                    "CLEANUP_UNCONFIRMED",
                );
                shutdown_requested = true;
            }

            if root_code.is_none() {
                if let Some(root) = &process {
                    match unsafe { WaitForSingleObject(root.raw(), 0) } {
                        WAIT_OBJECT_0 => {
                            let mut code = 0u32;
                            if unsafe { GetExitCodeProcess(root.raw(), &mut code) } != 0 {
                                root_code = Some(code);
                                for waiter in root_waiters.drain(..) {
                                    resolve(
                                        waiter.deferred,
                                        waiter.slot,
                                        RootExitResult { code, signal: None },
                                    );
                                }
                            } else {
                                for waiter in root_waiters.drain(..) {
                                    reject(waiter.deferred, "ROOT_EXIT_QUERY_FAILED");
                                }
                                if !emitted_error {
                                    emitted_error = true;
                                    let _ = emit_critical(
                                        &tsfn,
                                        &permits,
                                        &pending_data,
                                        NativeEvent::Error("ROOT_EXIT_QUERY_FAILED"),
                                    );
                                }
                            }
                        }
                        WAIT_TIMEOUT => {}
                        _ => {
                            for waiter in root_waiters.drain(..) {
                                reject(waiter.deferred, "ROOT_WAIT_FAILED");
                            }
                            if !emitted_error {
                                emitted_error = true;
                                let _ = emit_critical(
                                    &tsfn,
                                    &permits,
                                    &pending_data,
                                    NativeEvent::Error("ROOT_WAIT_FAILED"),
                                );
                            }
                        }
                    }
                }
            }

            if root_code.is_some() && !emitted_exit {
                emitted_exit = true;
                if !emit_critical(
                    &tsfn,
                    &permits,
                    &pending_data,
                    NativeEvent::Exit(root_code.unwrap()),
                ) {
                    shutdown.store(true, Ordering::Release);
                }
            }

            let now = Instant::now();
            let mut index = 0;
            while index < root_waiters.len() {
                if now >= root_waiters[index].deadline {
                    let waiter = root_waiters.swap_remove(index);
                    reject(waiter.deferred, "ROOT_EXIT_TIMEOUT");
                } else {
                    index += 1;
                }
            }
            if !cleanup_waiters.is_empty() || terminate_started || root_code.is_some() {
                if let Some(job_handle) = &job {
                    match active_processes(job_handle.raw()) {
                        Some(0) => {
                            terminate_started = false;
                            confirmed_zero = root_code.is_some()
                                && stream_count == 2
                                && pending_data.load(Ordering::Acquire) == 0;
                            let now = Instant::now();
                            let mut i = 0;
                            while i < cleanup_waiters.len() {
                                if !confirmed_zero {
                                    let expired = match &cleanup_waiters[i] {
                                        CleanupWaiter::Report { deadline, .. }
                                        | CleanupWaiter::Dispose { deadline, .. } => {
                                            now >= *deadline
                                        }
                                    };
                                    if !expired {
                                        i += 1;
                                        continue;
                                    }
                                    match cleanup_waiters.swap_remove(i) {
                                        CleanupWaiter::Report { deferred, slot, .. } => resolve(
                                            deferred,
                                            slot,
                                            TerminationResult {
                                                confirmed: false,
                                                active_processes: 0,
                                            },
                                        ),
                                        CleanupWaiter::Dispose { deferred, .. } => {
                                            reject(deferred, "CLEANUP_UNCONFIRMED")
                                        }
                                    }
                                    continue;
                                }
                                match cleanup_waiters.swap_remove(i) {
                                    CleanupWaiter::Report { deferred, slot, .. } => resolve(
                                        deferred,
                                        slot,
                                        TerminationResult {
                                            confirmed: true,
                                            active_processes: 0,
                                        },
                                    ),
                                    CleanupWaiter::Dispose { deferred, slot, .. } => {
                                        let _ = close_write_submissions(&write_closed, &write_gate);
                                        job.take();
                                        process.take();
                                        let _ = writer.send(WriterCommand::Shutdown);
                                        disposed.store(true, Ordering::Release);
                                        shutdown.store(true, Ordering::Release);
                                        resolve(deferred, slot, ());
                                    }
                                }
                            }
                        }
                        Some(active) => {
                            confirmed_zero = false;
                            let now = Instant::now();
                            let mut i = 0;
                            while i < cleanup_waiters.len() {
                                let expired = match &cleanup_waiters[i] {
                                    CleanupWaiter::Report { deadline, .. }
                                    | CleanupWaiter::Dispose { deadline, .. } => now >= *deadline,
                                };
                                if expired {
                                    match cleanup_waiters.swap_remove(i) {
                                        CleanupWaiter::Report { deferred, slot, .. } => resolve(
                                            deferred,
                                            slot,
                                            TerminationResult {
                                                confirmed: false,
                                                active_processes: active,
                                            },
                                        ),
                                        CleanupWaiter::Dispose { deferred, .. } => {
                                            reject(deferred, "CLEANUP_UNCONFIRMED")
                                        }
                                    }
                                } else {
                                    i += 1;
                                }
                            }
                        }
                        None => {
                            terminate_started = false;
                            for (waiter, code) in drain_with_error(
                                &mut cleanup_waiters,
                                "JOB_ACCOUNTING_QUERY_FAILED",
                            ) {
                                match waiter {
                                    CleanupWaiter::Report { deferred, .. } => {
                                        reject(deferred, code)
                                    }
                                    CleanupWaiter::Dispose { deferred, .. } => {
                                        reject(deferred, code)
                                    }
                                }
                            }
                            if !emitted_error {
                                emitted_error = true;
                                let _ = emit_critical(
                                    &tsfn,
                                    &permits,
                                    &pending_data,
                                    NativeEvent::Error("JOB_ACCOUNTING_QUERY_FAILED"),
                                );
                            }
                        }
                    }
                }
            }

            let expected = expected_streams.load(Ordering::Acquire).min(2) as u8;
            if shutdown_requested && stream_count >= expected {
                break;
            }
            if disposed.load(Ordering::Acquire) && stream_count >= expected {
                break;
            }
            if confirmed_zero
                && root_code.is_some()
                && stream_count == 2
                && cleanup_waiters.is_empty()
            {
                // Keep the Job handle alive for explicit dispose/retry; sleep for commands only.
                match rx.recv() {
                    Ok(command) => process_command(
                        command,
                        &mut root_waiters,
                        &mut cleanup_waiters,
                        &mut terminate_started,
                        confirmed_zero,
                        job.as_ref(),
                        &mut emitted_error,
                        &tsfn,
                        &permits,
                        &pending_data,
                    ),
                    Err(_) => shutdown.store(true, Ordering::Release),
                }
                continue;
            }
            let timeout = if root_code.is_some() && root_waiters.is_empty() {
                Duration::from_millis(50)
            } else {
                Duration::from_millis(10)
            };
            match rx.recv_timeout(timeout) {
                Ok(ControlCommand::StreamDrained) => {
                    stream_count = stream_count.saturating_add(1).min(2)
                }
                Ok(command) => process_command(
                    command,
                    &mut root_waiters,
                    &mut cleanup_waiters,
                    &mut terminate_started,
                    confirmed_zero,
                    job.as_ref(),
                    &mut emitted_error,
                    &tsfn,
                    &permits,
                    &pending_data,
                ),
                Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
                    shutdown.store(true, Ordering::Release)
                }
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            }
        }
        fail_pending_waiters(
            &mut root_waiters,
            &mut cleanup_waiters,
            "PROCESS_DISPOSED",
            "CLEANUP_UNCONFIRMED",
        );
        for command in rx.try_iter() {
            match command {
                ControlCommand::WaitRoot(_, deferred, _) => reject(deferred, "PROCESS_DISPOSED"),
                ControlCommand::Terminate(_, deferred, _) => {
                    reject(deferred, "CLEANUP_UNCONFIRMED")
                }
                ControlCommand::Dispose(_, deferred, _) => reject(deferred, "CLEANUP_UNCONFIRMED"),
                ControlCommand::StreamDrained | ControlCommand::Failure(_) => {}
            }
        }
        if let Ok(_gate) = write_gate.lock() {
            write_closed.store(true, Ordering::Release);
            disposed.store(true, Ordering::Release);
        } else {
            write_closed.store(true, Ordering::Release);
            disposed.store(true, Ordering::Release);
        }
        actor_alive.store(false, Ordering::Release);
    }

    fn fail_pending_waiters(
        root_waiters: &mut Vec<RootWaiter>,
        cleanup_waiters: &mut Vec<CleanupWaiter>,
        root_code: &'static str,
        cleanup_code: &'static str,
    ) {
        let (roots, cleanups) =
            settle_pending(root_waiters, cleanup_waiters, root_code, cleanup_code);
        for (waiter, code) in roots {
            reject(waiter.deferred, code);
        }
        for (waiter, code) in cleanups {
            match waiter {
                CleanupWaiter::Report { deferred, .. } => reject(deferred, code),
                CleanupWaiter::Dispose { deferred, .. } => reject(deferred, code),
            }
        }
    }

    fn process_command(
        command: ControlCommand,
        root_waiters: &mut Vec<RootWaiter>,
        cleanup_waiters: &mut Vec<CleanupWaiter>,
        terminate_started: &mut bool,
        confirmed_zero: bool,
        job: Option<&OwnedHandle>,
        emitted_error: &mut bool,
        tsfn: &EventTsfn,
        permits: &Arc<AtomicUsize>,
        pending_data: &Arc<AtomicUsize>,
    ) {
        match command {
            ControlCommand::WaitRoot(deadline, deferred, slot) => root_waiters.push(RootWaiter {
                deadline,
                deferred,
                slot,
            }),
            ControlCommand::Terminate(deadline, deferred, slot) => {
                if !*terminate_started && !confirmed_zero {
                    let Some(job) = job else {
                        reject(deferred, "PROCESS_DISPOSED");
                        return;
                    };
                    if unsafe { TerminateJobObject(job.raw(), 1) } == 0 {
                        reject(deferred, "JOB_TERMINATE_FAILED");
                        if !*emitted_error {
                            *emitted_error = true;
                            let _ = emit_critical(
                                tsfn,
                                permits,
                                pending_data,
                                NativeEvent::Error("JOB_TERMINATE_FAILED"),
                            );
                        }
                        return;
                    }
                    *terminate_started = true;
                }
                cleanup_waiters.push(CleanupWaiter::Report {
                    deadline,
                    deferred,
                    slot,
                });
            }
            ControlCommand::Dispose(deadline, deferred, slot) => {
                if !*terminate_started && !confirmed_zero {
                    let Some(job) = job else {
                        resolve(deferred, slot, ());
                        return;
                    };
                    if unsafe { TerminateJobObject(job.raw(), 1) } == 0 {
                        reject(deferred, "JOB_TERMINATE_FAILED");
                        if !*emitted_error {
                            *emitted_error = true;
                            let _ = emit_critical(
                                tsfn,
                                permits,
                                pending_data,
                                NativeEvent::Error("JOB_TERMINATE_FAILED"),
                            );
                        }
                        return;
                    }
                    *terminate_started = true;
                }
                cleanup_waiters.push(CleanupWaiter::Dispose {
                    deadline,
                    deferred,
                    slot,
                });
            }
            ControlCommand::StreamDrained => {}
            ControlCommand::Failure(code) => {
                if !*emitted_error {
                    *emitted_error = true;
                    if !emit_critical(tsfn, permits, pending_data, NativeEvent::Error(code)) { /* env closing: actor handles fail-closed shutdown */
                    }
                }
                if let Some(job) = job {
                    if unsafe { TerminateJobObject(job.raw(), 1) } != 0 {
                        *terminate_started = true;
                    }
                }
            }
        }
    }

    fn launch(
        options: WindowsJobStartOptions,
        tsfn: Arc<EventTsfn>,
        start_deadline: Instant,
    ) -> Result<WindowsJobProcess, &'static str> {
        let stdout_cap = options.max_stdout_bytes.unwrap_or(DEFAULT_OUTPUT_LIMIT);
        let stderr_cap = options.max_stderr_bytes.unwrap_or(DEFAULT_OUTPUT_LIMIT);
        let start_timeout_ms = options.start_timeout_ms.unwrap_or(5_000);
        let deadline_ms = options.deadline_ms.unwrap_or(DEFAULT_PROCESS_DEADLINE_MS);
        if stdout_cap > MAX_OUTPUT_LIMIT
            || stderr_cap > MAX_OUTPUT_LIMIT
            || start_timeout_ms == 0
            || start_timeout_ms > MAX_START_TIMEOUT_MS
            || deadline_ms == 0
            || deadline_ms > MAX_PROCESS_DEADLINE_MS
        {
            return Err("INVALID_PROCESS_LIMITS");
        }
        let RawProcess {
            job,
            process,
            primary_thread,
            pid,
            stdin,
            stdout,
            stderr,
        } = create_process(options, start_deadline)?;
        if Instant::now() >= start_deadline {
            // Startup has already timed out; spend only a bounded grace period
            // trying to prove that the process born into this Job is gone.
            let cleanup_deadline = Instant::now() + START_CLEANUP_TIMEOUT;
            let confirmed = cleanup_confirmed_before_deadline(
                cleanup_deadline,
                || unsafe { TerminateJobObject(job.raw(), 1) != 0 },
                || active_processes(job.raw()),
            );
            return Err(if confirmed {
                "START_TIMEOUT"
            } else {
                "START_TIMEOUT_CLEANUP_UNCONFIRMED"
            });
        }
        let (command_tx, command_rx) = sync_channel(CONTROL_QUEUE_SIZE);
        let (write_tx, write_rx) = sync_channel(WRITE_QUEUE_SIZE);
        let shutdown = Arc::new(AtomicBool::new(false));
        let disposed = Arc::new(AtomicBool::new(false));
        let write_closed = Arc::new(AtomicBool::new(false));
        let write_gate = Arc::new(Mutex::new(()));
        let actor_alive = Arc::new(AtomicBool::new(true));
        let control = ProcessControl {
            pid,
            commands: command_tx.clone(),
            writes: write_tx.clone(),
            shutdown: shutdown.clone(),
            disposed: disposed.clone(),
            write_closed: write_closed.clone(),
            write_gate: write_gate.clone(),
        };
        let permits = Arc::new(AtomicUsize::new(0));
        let pending_data = Arc::new(AtomicUsize::new(0));
        let deadline = Instant::now() + Duration::from_millis(deadline_ms as u64);

        let actor_tsfn = tsfn.clone();
        let actor_permits = permits.clone();
        let actor_pending_data = pending_data.clone();
        let actor_shutdown = shutdown.clone();
        let actor_disposed = disposed.clone();
        let actor_write_closed = write_closed.clone();
        let actor_write_gate = write_gate.clone();
        let actor_alive_thread = actor_alive.clone();
        let expected_streams = Arc::new(AtomicUsize::new(2));
        let actor_expected_streams = expected_streams.clone();
        let mut started_threads = Vec::with_capacity(4);
        if thread::Builder::new()
            .name("dz23-job-supervisor".into())
            .spawn(move || {
                supervisor_loop(
                    Some(job),
                    Some(process),
                    command_rx,
                    write_tx,
                    actor_shutdown,
                    actor_disposed,
                    actor_write_closed,
                    actor_write_gate,
                    actor_alive_thread,
                    actor_tsfn,
                    actor_permits,
                    actor_pending_data,
                    actor_expected_streams,
                    deadline,
                )
            })
            .map(|handle| started_threads.push(handle))
            .is_err()
        {
            return Err("NATIVE_THREAD_START_FAILED");
        }

        if thread::Builder::new()
            .name("dz23-job-stdin".into())
            .spawn(move || writer_loop(stdin, write_rx))
            .map(|handle| started_threads.push(handle))
            .is_err()
        {
            expected_streams.store(0, Ordering::Release);
            control.shutdown.store(true, Ordering::Release);
            let _ = control.writes.send(WriterCommand::Shutdown);
            join_started_threads_bounded(started_threads, Instant::now() + START_CLEANUP_TIMEOUT);
            return Err("NATIVE_THREAD_START_FAILED");
        }
        let mut started_readers = 0usize;
        for (file, kind, output_cap) in [
            (stdout, "stdout", stdout_cap),
            (stderr, "stderr", stderr_cap),
        ] {
            let reader_tsfn = tsfn.clone();
            let reader_permits = permits.clone();
            let reader_pending_data = pending_data.clone();
            let reader_tx = command_tx.clone();
            if thread::Builder::new()
                .name(format!("dz23-job-{kind}"))
                .spawn(move || {
                    read_stream(
                        file,
                        kind,
                        output_cap,
                        reader_tsfn,
                        reader_permits,
                        reader_pending_data,
                        reader_tx,
                    )
                })
                .map(|handle| started_threads.push(handle))
                .is_err()
            {
                expected_streams.store(
                    expected_streams_after_startup_failure(started_readers),
                    Ordering::Release,
                );
                control.shutdown.store(true, Ordering::Release);
                let _ = control.writes.send(WriterCommand::Shutdown);
                join_started_threads_bounded(
                    started_threads,
                    Instant::now() + START_CLEANUP_TIMEOUT,
                );
                return Err("NATIVE_THREAD_START_FAILED");
            }
            started_readers += 1;
        }
        if !startup_can_resume(true, true, started_readers)
            || Instant::now() >= start_deadline
            || unsafe { ResumeThread(primary_thread.raw()) } == u32::MAX
        {
            control.shutdown.store(true, Ordering::Release);
            let _ = control.writes.send(WriterCommand::Shutdown);
            join_started_threads_bounded(started_threads, Instant::now() + START_CLEANUP_TIMEOUT);
            return Err("START_RESUME_FAILED_CLEANUP_UNCONFIRMED");
        }
        drop(primary_thread);
        Ok(WindowsJobProcess { inner: control })
    }

    fn join_started_threads_bounded(handles: Vec<thread::JoinHandle<()>>, deadline: Instant) {
        for handle in handles {
            while !handle.is_finished() && Instant::now() < deadline {
                thread::sleep(Duration::from_millis(5));
            }
            if handle.is_finished() {
                let _ = handle.join();
            }
            // A still-running native thread is detached; joining it here would
            // turn a bounded startup failure into an unbounded wait.
        }
    }

    #[napi]
    pub struct WindowsJobProcess {
        inner: ProcessControl,
    }

    #[napi]
    impl WindowsJobProcess {
        #[napi]
        pub fn start(
            env: Env,
            options: WindowsJobStartOptions,
            on_event: Function<'_, (Unknown<'static>,), Unknown<'static>>,
        ) -> napi::Result<PromiseRaw<'static, WindowsJobProcess>> {
            let start_timeout_ms = options.start_timeout_ms.unwrap_or(5_000);
            if start_timeout_ms == 0 || start_timeout_ms > MAX_START_TIMEOUT_MS {
                return Err(napi::Error::from_reason("START_TIMEOUT_OUT_OF_RANGE"));
            }
            let start_deadline = Instant::now() + Duration::from_millis(start_timeout_ms as u64);
            let tsfn = on_event
                .build_threadsafe_function::<EventEnvelope>()
                .callee_handled::<true>()
                .max_queue_size::<EVENT_QUEUE_SIZE>()
                .build_callback(|ctx| {
                    to_js_event(ctx.env, ctx.value).map(|event| FnArgs { data: (event,) })
                })?;
            let tsfn = Arc::new(tsfn);
            let (deferred, promise, slot) = make_deferred::<WindowsJobProcess>(&env)?;
            let fallback = deferred.clone();
            let thread_tsfn = tsfn.clone();
            let spawn = thread::Builder::new()
                .name("dz23-job-start".into())
                .spawn(move || match launch(options, thread_tsfn, start_deadline) {
                    Ok(handle) => resolve(deferred, slot, handle),
                    Err(code) => reject(deferred, code),
                });
            if spawn.is_err() {
                reject(fallback, "NATIVE_THREAD_START_FAILED");
            }
            Ok(promise)
        }

        #[napi(getter)]
        pub fn pid(&self) -> u32 {
            self.inner.pid
        }

        #[napi]
        pub fn write_stdin(
            &self,
            env: Env,
            data: napi::bindgen_prelude::Buffer,
        ) -> napi::Result<PromiseRaw<'static, ()>> {
            let (deferred, promise, slot) = make_deferred::<()>(&env)?;
            if data.len() > MAX_STDIN_WRITE {
                reject(deferred, "STDIN_WRITE_TOO_LARGE");
                return Ok(promise);
            }
            let _gate = match self.inner.write_gate.lock() {
                Ok(gate) => gate,
                Err(_) => {
                    reject(deferred, "PROCESS_DISPOSED");
                    return Ok(promise);
                }
            };
            if !write_submission_allowed(
                self.inner.write_closed.load(Ordering::Acquire),
                self.inner.disposed.load(Ordering::Acquire),
            ) {
                reject(deferred, "PROCESS_DISPOSED");
                return Ok(promise);
            }
            let bytes = data.to_vec();
            match self
                .inner
                .writes
                .try_send(WriterCommand::Write(bytes, deferred, slot))
            {
                Ok(()) => {}
                Err(TrySendError::Full(WriterCommand::Write(_, d, _))) => {
                    reject(d, "WRITE_QUEUE_FULL")
                }
                Err(TrySendError::Disconnected(WriterCommand::Write(_, d, _))) => {
                    reject(d, "STDIN_CLOSED")
                }
                _ => {}
            }
            Ok(promise)
        }

        #[napi]
        pub fn close_stdin(&self, env: Env) -> napi::Result<PromiseRaw<'static, ()>> {
            let (deferred, promise, slot) = make_deferred::<()>(&env)?;
            let _gate = match self.inner.write_gate.lock() {
                Ok(gate) => gate,
                Err(_) => {
                    reject(deferred, "PROCESS_DISPOSED");
                    return Ok(promise);
                }
            };
            if !write_submission_allowed(
                self.inner.write_closed.load(Ordering::Acquire),
                self.inner.disposed.load(Ordering::Acquire),
            ) {
                resolve(deferred, slot, ());
                return Ok(promise);
            }
            match self
                .inner
                .writes
                .try_send(WriterCommand::Close(deferred, slot))
            {
                Ok(()) => {}
                Err(TrySendError::Full(WriterCommand::Close(d, _))) => {
                    reject(d, "WRITE_QUEUE_FULL")
                }
                Err(TrySendError::Disconnected(WriterCommand::Close(d, _))) => {
                    reject(d, "STDIN_CLOSED")
                }
                _ => {}
            }
            Ok(promise)
        }

        #[napi]
        pub fn wait_root_exit(
            &self,
            env: Env,
            timeout_ms: u32,
        ) -> napi::Result<PromiseRaw<'static, RootExitResult>> {
            let (deferred, promise, slot) = make_deferred::<RootExitResult>(&env)?;
            if timeout_ms > MAX_API_TIMEOUT_MS {
                reject(deferred, "TIMEOUT_OUT_OF_RANGE");
                return Ok(promise);
            }
            if let Err(command) = self.inner.commands.try_send(ControlCommand::WaitRoot(
                Instant::now() + Duration::from_millis(timeout_ms as u64),
                deferred,
                slot,
            )) {
                match command {
                    TrySendError::Full(ControlCommand::WaitRoot(_, d, _)) => {
                        reject(d, "CONTROL_QUEUE_FULL")
                    }
                    TrySendError::Disconnected(ControlCommand::WaitRoot(_, d, _)) => {
                        reject(d, "PROCESS_DISPOSED")
                    }
                    _ => {}
                }
            }
            Ok(promise)
        }

        #[napi]
        pub fn terminate_and_wait(
            &self,
            env: Env,
            timeout_ms: u32,
        ) -> napi::Result<PromiseRaw<'static, TerminationResult>> {
            let (deferred, promise, slot) = make_deferred::<TerminationResult>(&env)?;
            if timeout_ms > MAX_API_TIMEOUT_MS {
                reject(deferred, "TIMEOUT_OUT_OF_RANGE");
                return Ok(promise);
            }
            let command = ControlCommand::Terminate(
                Instant::now() + Duration::from_millis(timeout_ms as u64),
                deferred,
                slot,
            );
            if let Err(command) = self.inner.commands.try_send(command) {
                match command {
                    TrySendError::Full(ControlCommand::Terminate(_, d, _)) => {
                        reject(d, "CONTROL_QUEUE_FULL")
                    }
                    TrySendError::Disconnected(ControlCommand::Terminate(_, d, _)) => {
                        reject(d, "PROCESS_DISPOSED")
                    }
                    _ => {}
                }
            }
            Ok(promise)
        }

        #[napi]
        pub fn dispose(&self, env: Env) -> napi::Result<PromiseRaw<'static, ()>> {
            let (deferred, promise, slot) = make_deferred::<()>(&env)?;
            if self.inner.disposed.load(Ordering::Acquire) {
                resolve(deferred, slot, ());
                return Ok(promise);
            }
            let _gate = match self.inner.write_gate.lock() {
                Ok(gate) => gate,
                Err(_) => {
                    reject(deferred, "PROCESS_DISPOSED");
                    return Ok(promise);
                }
            };
            if self.inner.disposed.load(Ordering::Acquire) {
                resolve(deferred, slot, ());
                return Ok(promise);
            }
            let was_closed = self.inner.write_closed.swap(true, Ordering::AcqRel);
            let command = ControlCommand::Dispose(
                Instant::now() + Duration::from_millis(DEFAULT_DISPOSE_TIMEOUT_MS as u64),
                deferred,
                slot,
            );
            if let Err(command) = self.inner.commands.try_send(command) {
                match command {
                    TrySendError::Full(ControlCommand::Dispose(_, d, _)) => {
                        self.inner.write_closed.store(was_closed, Ordering::Release);
                        reject(d, "CONTROL_QUEUE_FULL")
                    }
                    TrySendError::Disconnected(ControlCommand::Dispose(_, d, _)) => {
                        self.inner.write_closed.store(was_closed, Ordering::Release);
                        reject(d, "PROCESS_DISPOSED")
                    }
                    _ => {}
                }
            }
            Ok(promise)
        }
    }

    impl Drop for WindowsJobProcess {
        fn drop(&mut self) {
            self.inner.shutdown.store(true, Ordering::Release);
        }
    }
}

#[cfg(windows)]
pub use win::{WindowsJobProcess, WindowsJobStartOptions};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_windows_arguments_with_quotes_and_trailing_backslashes() {
        assert_eq!(quote_windows_arg(""), "\"\"");
        assert_eq!(quote_windows_arg("plain"), "plain");
        assert_eq!(quote_windows_arg("two words"), "\"two words\"");
        assert_eq!(quote_windows_arg("a\\\"b"), "\"a\\\\\\\"b\"");
        assert_eq!(
            quote_windows_arg("ends with \\"),
            format!("\"ends with {}\"", "\\\\")
        );
    }

    #[test]
    fn builds_explicit_windows_command_line_from_application_and_arguments() {
        let args = vec!["two words".to_owned(), "a\\\"b".to_owned()];
        let encoded = command_line("C:\\Program Files\\agent.exe", &args).unwrap();
        let text = String::from_utf16(&encoded[..encoded.len() - 1]).unwrap();
        assert_eq!(
            text,
            "\"C:\\Program Files\\agent.exe\" \"two words\" \"a\\\\\\\"b\""
        );
    }

    #[test]
    fn environment_block_is_sorted_and_double_terminated() {
        let env = HashMap::from([
            ("Z".to_owned(), "last".to_owned()),
            ("A".to_owned(), "first".to_owned()),
        ]);
        let block = environment_block(&env).unwrap();
        assert!(block
            .windows(8)
            .any(|w| w == "A=first".encode_utf16().chain([0]).collect::<Vec<_>>()));
        assert_eq!(&block[block.len() - 2..], &[0, 0]);
        assert_eq!(environment_block(&HashMap::new()).unwrap(), vec![0, 0]);
    }

    #[test]
    fn rejects_nuls_and_invalid_environment_entries() {
        assert_eq!(
            validate_entries(
                "C:\\bin\\agent.exe",
                "C:\\work",
                &["bad\0arg".into()],
                &HashMap::new()
            ),
            Err("INVALID_ARGUMENT")
        );
        assert_eq!(
            validate_entries(
                "C:\\bin\\agent.exe",
                "C:\\work",
                &[],
                &HashMap::from([("BAD=KEY".into(), "v".into())])
            ),
            Err("INVALID_ENVIRONMENT")
        );
    }

    #[test]
    fn cleanup_state_never_confirms_without_zero_accounting() {
        assert_eq!(
            FailureState::Active.after_terminate(true, Some(0)),
            FailureState::ConfirmedEmpty
        );
        assert_eq!(
            FailureState::Active.after_terminate(true, Some(2)),
            FailureState::TerminationRequested
        );
        assert_eq!(
            FailureState::Active.after_terminate(true, None),
            FailureState::Unconfirmed
        );
        assert_eq!(
            FailureState::Active.after_terminate(false, Some(0)),
            FailureState::Unconfirmed
        );
        assert_eq!(
            FailureState::Disposed.after_terminate(true, Some(0)),
            FailureState::Disposed
        );
    }

    #[test]
    fn cleanup_confirmation_requires_successful_termination_and_zero_accounting() {
        assert!(cleanup_observation(true, Some(0)));
        assert!(!cleanup_observation(false, Some(0)));
        assert!(!cleanup_observation(true, Some(1)));
        assert!(!cleanup_observation(true, None));
    }

    #[test]
    fn startup_failure_waits_only_for_readers_that_started() {
        assert_eq!(expected_streams_after_startup_failure(0), 0);
        assert_eq!(expected_streams_after_startup_failure(1), 1);
        assert_eq!(expected_streams_after_startup_failure(2), 2);
        assert_eq!(expected_streams_after_startup_failure(7), 2);
    }

    #[test]
    fn process_is_not_resumed_until_all_required_threads_are_ready() {
        assert!(!startup_can_resume(false, true, 2));
        assert!(!startup_can_resume(true, false, 2));
        assert!(!startup_can_resume(true, true, 1));
        assert!(startup_can_resume(true, true, 2));
    }

    #[test]
    fn deadline_termination_failure_retries_then_reports_unconfirmed_cleanup() {
        assert_eq!(deadline_failure_action(1), DeadlineFailureAction::Retry);
        assert_eq!(deadline_failure_action(2), DeadlineFailureAction::Retry);
        assert_eq!(
            deadline_failure_action(3),
            DeadlineFailureAction::CloseJobAndReportUnconfirmed
        );
    }

    #[test]
    fn writes_after_dispose_are_rejected_by_the_shared_gate_policy() {
        assert!(write_submission_allowed(false, false));
        assert!(!write_submission_allowed(true, false));
        let disposed = std::sync::atomic::AtomicBool::new(false);
        let write_closed = std::sync::atomic::AtomicBool::new(false);
        let write_gate = std::sync::Mutex::new(());
        assert_eq!(
            close_write_submissions(&write_closed, &write_gate),
            Some(false)
        );
        assert!(!disposed.load(std::sync::atomic::Ordering::Acquire));
        assert!(!write_submission_allowed(
            write_closed.load(std::sync::atomic::Ordering::Acquire),
            disposed.load(std::sync::atomic::Ordering::Acquire)
        ));
    }

    #[test]
    fn write_gate_restores_prior_state_when_dispose_enqueue_fails() {
        let write_closed = std::sync::atomic::AtomicBool::new(false);
        let gate = std::sync::Mutex::new(());
        let prior = close_write_submissions(&write_closed, &gate).unwrap();
        assert!(write_closed.load(std::sync::atomic::Ordering::Acquire));
        restore_write_submissions(&write_closed, &gate, prior);
        assert!(!write_closed.load(std::sync::atomic::Ordering::Acquire));
    }

    #[test]
    fn deadline_confirmation_has_a_bounded_grace_period() {
        let now = std::time::Instant::now();
        assert!(!deadline_confirmation_expired(now, None));
        assert!(!deadline_confirmation_expired(
            now,
            Some(now + std::time::Duration::from_millis(10))
        ));
        assert!(deadline_confirmation_expired(
            now,
            Some(now - std::time::Duration::from_millis(1))
        ));
    }

    #[test]
    fn supervisor_exit_settles_every_pending_waiter_with_explicit_errors() {
        let mut roots = vec!["root-a", "root-b"];
        let mut cleanups = vec!["report", "dispose"];
        let (root_results, cleanup_results) = settle_pending(
            &mut roots,
            &mut cleanups,
            "PROCESS_DISPOSED",
            "CLEANUP_UNCONFIRMED",
        );
        assert!(roots.is_empty());
        assert!(cleanups.is_empty());
        assert_eq!(root_results.len(), 2);
        assert!(root_results
            .iter()
            .all(|(_, error)| *error == "PROCESS_DISPOSED"));
        assert_eq!(cleanup_results.len(), 2);
        assert!(cleanup_results
            .iter()
            .all(|(_, error)| *error == "CLEANUP_UNCONFIRMED"));
    }

    #[test]
    fn failed_accounting_query_drains_and_rejects_all_cleanup_waiters() {
        let mut waiters = vec!["report-a", "dispose-b", "report-c"];
        let rejected = drain_with_error(&mut waiters, "JOB_ACCOUNTING_QUERY_FAILED");
        assert!(waiters.is_empty());
        assert_eq!(rejected.len(), 3);
        assert_eq!(
            rejected,
            vec![
                ("report-a", "JOB_ACCOUNTING_QUERY_FAILED"),
                ("dispose-b", "JOB_ACCOUNTING_QUERY_FAILED"),
                ("report-c", "JOB_ACCOUNTING_QUERY_FAILED")
            ]
        );
    }

    #[test]
    fn startup_cleanup_deadline_returns_unconfirmed_when_termination_or_query_fails() {
        let deadline = std::time::Instant::now() - std::time::Duration::from_millis(1);
        assert!(!cleanup_confirmed_before_deadline(
            deadline,
            || false,
            || Some(0)
        ));
        assert!(!cleanup_confirmed_before_deadline(
            deadline,
            || true,
            || None
        ));
        assert!(cleanup_confirmed_before_deadline(
            deadline,
            || true,
            || Some(0)
        ));
    }
}
