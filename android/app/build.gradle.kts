plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("app.cash.paparazzi")
}

// Release signing comes from the environment (GitHub Actions secrets); the keystore is never in the repository.
val keystorePath: String? = System.getenv("VARA_KEYSTORE")

android {
    namespace = "io.github.lahkiri.vara.mobile"
    compileSdk = 34

    defaultConfig {
        applicationId = "io.github.lahkiri.vara.mobile"
        minSdk = 26
        targetSdk = 34
        versionCode = (System.getenv("VARA_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("VARA_VERSION_NAME") ?: "0.1.0-dev"
    }

    // The terminal's own small library (src/main/cpp/pty.c), for the same processors proot is built for.
    ndkVersion = "26.1.10909125"
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt") } }
    defaultConfig { ndk { abiFilters += setOf("arm64-v8a", "armeabi-v7a", "x86_64") } }

    signingConfigs {
        if (keystorePath != null) {
            create("release") {
                storeFile = file(keystorePath)
                storePassword = System.getenv("VARA_KEYSTORE_PASSWORD")
                keyAlias = System.getenv("VARA_KEY_ALIAS")
                keyPassword = System.getenv("VARA_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (keystorePath != null) signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        buildConfig = true
        compose = true
    }
    composeOptions {
        // Paired with Kotlin 1.9.24 (developer.android.com/jetpack/androidx/releases/compose-kotlin).
        kotlinCompilerExtensionVersion = "1.5.14"
    }
    packaging {
        resources.excludes += setOf("META-INF/AL2.0", "META-INF/LGPL2.1", "META-INF/*.kotlin_module")
        // proot and its loader are programs packaged as lib*.so (android/native/README.md): they must be extracted
        // to the native library folder, where Android lets an app run them, and must not be stripped or changed.
        jniLibs {
            useLegacyPackaging = true
            keepDebugSymbols += "**/*.so"
        }
    }
    testOptions {
        unitTests.isReturnDefaultValues = true
        unitTests.all {
            // The end-to-end contract test runs against a real host when CI starts one (see .github/workflows/ci.yml).
            it.environment("VARA_E2E_URL", System.getenv("VARA_E2E_URL") ?: "")
            it.environment("VARA_E2E_OWNER", System.getenv("VARA_E2E_OWNER") ?: "")
            it.environment("VARA_E2E_REQUIRED", System.getenv("VARA_E2E_REQUIRED") ?: "")
        }
    }
    lint {
        abortOnError = true
        checkReleaseBuilds = false
    }
}

dependencies {
    // Compose + Material 3 for the interface (the earlier hand-built views were too plain to use). Nothing else:
    // no navigation, image or network library — HttpURLConnection, org.json and the Keystore cover the rest.
    val bom = platform("androidx.compose:compose-bom:2024.06.00")
    implementation(bom)
    implementation("androidx.activity:activity-compose:1.9.0")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.foundation:foundation")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.compose.ui:ui-tooling-preview")
    testImplementation("junit:junit:4.13.2")
    // Test only: the real org.json, so the JVM tests can run HostClient (the platform has it on the phone).
    testImplementation("org.json:json:20240303")
}
