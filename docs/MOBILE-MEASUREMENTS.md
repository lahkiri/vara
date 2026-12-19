# VARA Mobile: measurements

**English** · [العربية](ar/MOBILE-MEASUREMENTS.md)

The acceptance phone is a **Redmi A5 with 3 GB of memory**. Numbers here are only what was actually measured, with the date and how.

## Measured on the build machine: 0.7 (2026-12-19)

| What | Value | How |
| --- | --- | --- |
| Release APK size | 1,258,786 bytes (unsigned; the signature adds a few KB) | `assembleRelease` (R8 shrinking and resource shrinking on) |
| Libraries in the APK | Jetpack Compose (UI, foundation, Material 3), activity-compose, Kotlin standard library | `app/build.gradle.kts` |
| Permissions added | foreground service (data sync), for a phone turn with the screen off | `AndroidManifest.xml` |

The size grew from 74 KB to about 1.3 MB with the move to Compose. Start-up time and memory with Compose on the 3 GB phone are exactly what the measurements below must show.

## Measured on the build machine: 0.6 (2026-12-19)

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
| The app started on a real phone | **0.6.1: yes**, by the owner on the Redmi A5 (the pairing screen opened). **0.7.0: yes**, by the owner on the Redmi A5 (welcome, settings, a new phone session and a chat; screenshots, not measurements) |
| A phone session with a real model key | **0.7.0: yes**, by the owner: an OpenAI-compatible provider (OpenRouter) with a free DeepSeek model answered a greeting. Its cost showed as unknown (the app has no price for that model). Found on the phone and fixed in 0.8.0: text with no colour was black on the dark welcome screen; the limit dialog was the grey system one; the chat showed nothing while the model was thinking. |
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
