plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
    // Renders each screen to a PNG on the JVM (no emulator): the screenshots are how the design is reviewed.
    id("app.cash.paparazzi") version "1.3.4" apply false
}
