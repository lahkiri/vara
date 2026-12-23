# Source of the native programs in the phone app

The complete source of every third-party program that ships inside the APK, in the exact versions it ships
([which files they are](../README.md)). Each release carries this folder as `vara-native-sources.tar.gz`, next to the APK.

| Archive | Built by |
|---|---|
| `proot-5.1.107.105.zip` | `termux-recipes/proot` (termux-packages `a24abd65`) |
| `talloc-2.5.0.tar.gz` | `termux-recipes/libtalloc` (termux-packages `bddd9721`) |
| `libandroid-shmem-0.7.tar.gz` | `termux-recipes/libandroid-shmem` (termux-packages `b25e2572`) |

The archives are the upstream files, unchanged; the checksums in `SHA256SUMS` are the ones the recipes ask for. The recipes
are used inside [termux-packages](https://github.com/termux/termux-packages) (`./build-package.sh -a aarch64 proot`).
`../fetch-proot.sh` then takes the built programs, renames them and changes talloc's library name with `patchelf`.
A program you build this way can replace the one in the app: put it in `app/src/main/jniLibs/<abi>/` and build the app.
