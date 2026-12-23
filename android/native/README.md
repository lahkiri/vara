# Native programs in the phone app

The app's Linux environment (docs/MOBILE.md §1c) runs a Linux distribution's own files without root, through
**proot**: it intercepts the system calls of the programs it starts and translates paths, so `/` is the
distribution's folder inside the app.

| File (per ABI in `app/src/main/jniLibs/`) | What | From | License |
|---|---|---|---|
| `libproot.so` | proot 5.1.107.105 (the program) | Termux package `proot` | GPL-2.0-or-later, [source](sources/proot-5.1.107.105.zip) |
| `libproot-loader.so`, `libproot-loader32.so` | proot's loader (starts each program inside) | same package | GPL-2.0-or-later, same source |
| `libtalloc.so` | talloc 2.5.0 (memory library proot uses) | Termux package `libtalloc` | LGPL-3.0-or-later, [source](sources/talloc-2.5.0.tar.gz) |
| `libandroid-shmem.so` | shared memory for Android | Termux package `libandroid-shmem` 0.7 | BSD-3-Clause, [source](sources/libandroid-shmem-0.7.tar.gz) |

**Why `.so`:** since Android 10 an app cannot run a program from its own data folder. Files packaged as `lib*.so`
are extracted to the app's native library folder, where it can, so the programs are packaged under those names.
`fetch-proot.sh` rebuilds every file: it downloads each package from Termux's repository, checks its SHA-256
against the list in the script (from Termux's package index), then only renames files and, with `patchelf`,
changes talloc's library name (`libtalloc.so.2` → `libtalloc.so`) and removes Termux's library search path.
Nothing in the programs' code is changed.

The proot that runs in the app is Termux's build of it, which supports Android (seccomp, `statx`, `/proc` quirks);
the older proot in desktop distributions does not run current Node.js.

The complete source of these programs, with the recipes they are built with, is in [sources/](sources/README.md) and is
attached to every release as `vara-native-sources.tar.gz`. The app shows the licences and where that source is under
Settings → Licences; the texts are inside the APK (`app/src/main/assets/licenses`).
