# VARA Mobile: measurements

**English** · [العربية](ar/MOBILE-MEASUREMENTS.md)

The acceptance phone is a **Redmi A5 with 3 GB of memory**. Numbers here are only what was actually measured, with the date and how.

## Measured on the build machine (2026-12-19)

| What | Value | How |
| --- | --- | --- |
| Release APK size | 73,533 bytes | `assembleRelease` (R8 shrinking on), signed with the release key |
| Debug APK size | 880,314 bytes | `assembleDebug` |
| Libraries in the APK | Kotlin standard library only | `app/build.gradle.kts` |
| Minimum Android | 8.0 (API 26); built for API 34 | `aapt2 dump badging` |
| Permissions | internet, notifications, foreground service (remote messaging) | `aapt2 dump badging` |

## Not measured yet on the phone

| What | Status |
| --- | --- |
| The app started on a real phone or emulator at all | **not yet**: only its protocol and client code have run (JVM tests, and against a real host in CI) |
| Cold start time | **not measured** |
| Memory with the app open / with only the notification service | **not measured** |
| Battery use per hour with the screen off and notifications on | **not measured** |
| Notifications arriving with the screen off on MIUI/HyperOS | **not checked** |

Why: the machine that built this release has no Android emulator (no hardware virtualisation) and no phone attached. Nothing above is estimated or guessed.

How to measure (about 70 minutes, with the phone on USB debugging):

```bash
./android/tools/measure.sh vara-mobile-<version>.apk 60
```

It writes a Markdown report (start-up over 5 runs, memory from `dumpsys meminfo`, battery from `dumpsys batterystats`). Paste it here with the date.
