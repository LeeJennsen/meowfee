import java.net.URI

// voi for Android: a Trusted Web Activity. The app is a thin shell that opens
// the voi server in Chrome, full screen, with the PWA's notifications, camera,
// microphone and location. Everything else is the web app itself.
plugins {
    id("com.android.application")
}

// The address baked into the app (override: -PvoiUrl=https://...)
val voiUrl: String = providers.gradleProperty("voiUrl").getOrElse("https://kopimew.tail9f2b42.ts.net").trimEnd('/')
val voiHost: String = URI(voiUrl).host

android {
    namespace = "com.leejennsen.kopimew"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.leejennsen.kopimew"
        minSdk = 24   // Android 7.0+, required by androidbrowserhelper
        targetSdk = 36
        versionCode = providers.gradleProperty("versionCode").getOrElse("1").toInt()
        versionName = providers.gradleProperty("versionName").getOrElse("dev")
        manifestPlaceholders["voiHost"] = voiHost
        manifestPlaceholders["voiUrl"] = "$voiUrl/"
        // must match /.well-known/assetlinks.json on the server (both directions verified)
        resValue(
            "string", "asset_statements",
            "[{ \\\"relation\\\": [\\\"delegate_permission/common.handle_all_urls\\\"], " +
                "\\\"target\\\": { \\\"namespace\\\": \\\"web\\\", \\\"site\\\": \\\"$voiUrl\\\" } }]",
        )
    }

    buildFeatures { resValues = true }

    signingConfigs {
        create("release") {
            // provided by CI from GitHub secrets; never committed
            storeFile = file(System.getenv("VOI_KEYSTORE") ?: "release.p12")
            storePassword = System.getenv("VOI_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("VOI_KEY_ALIAS") ?: "voi"
            keyPassword = System.getenv("VOI_KEYSTORE_PASSWORD")
            storeType = "pkcs12"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.7.4")
}
