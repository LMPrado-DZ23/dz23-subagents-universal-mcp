# Windows workspace handle proof

This standalone binary compiles the exact `nt_open.rs` module used by the N-API
prototype, without linking Node. Run it on Windows with Rust and a local NTFS
volume:

```powershell
./native/workspace-napi-probe/run-proof.ps1
```

The proof creates a temporary workspace containing a regular file, an internal
directory, a junction to an outside directory, and an outside hardlink to the
regular file. It checks regular-file reading, regular-directory opening,
hardlink denial, junction denial, then 20,000 component-relative opens while a
second thread swaps the junction and internal directory 300 times. The probe
fails if an outside marker can be opened or if the toggler never completes a
swap. The printed counts are observations from one Windows build and local
filesystem; they do not establish compatibility with every Windows version,
filesystem, redirector, filter driver, or the Node addon ABI.

This is an engineering proof harness, not an npm release test. The N-API addon
must still be linked and loaded, and equivalent runtime tests must run on Linux.
