plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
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
    // No AndroidX, no Compose, no network or JSON library: the platform has HttpURLConnection, org.json,
    // the Keystore and notifications. Only the Kotlin standard library ships in the APK.
    testImplementation("junit:junit:4.13.2")
    // Test only: the real org.json, so the JVM tests can run HostClient (the platform has it on the phone).
    testImplementation("org.json:json:20240303")
}
