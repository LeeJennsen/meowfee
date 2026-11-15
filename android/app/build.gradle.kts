import java.net.URI

// kopimew for Android: a Trusted Web Activity. The app is a thin shell that opens
// the kopimew server in Chrome, full screen, with the PWA's notifications, camera,
// microphone and location. Everything else is the web app itself.
plugins {
    id("com.android.application")
}

// The address baked into the app (override: -PkopimewUrl=https://...)
val kopimewUrl: String = providers.gradleProperty("kopimewUrl").getOrElse("https://kopimew.tail9f2b42.ts.net").trimEnd('/')
val kopimewHost: String = URI(kopimewUrl).host

android {
    namespace = "com.leejennsen.kopimew"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.leejennsen.kopimew"
        minSdk = 24   // Android 7.0+, required by androidbrowserhelper
        targetSdk = 36
        versionCode = providers.gradleProperty("versionCode").getOrElse("1").toInt()
        versionName = providers.gradleProperty("versionName").getOrElse("dev")
        manifestPlaceholders["kopimewHost"] = kopimewHost
        manifestPlaceholders["kopimewUrl"] = "$kopimewUrl/"
        // must match /.well-known/assetlinks.json on the server (both directions verified)
        resValue(
            "string", "asset_statements",
            "[{ \\\"relation\\\": [\\\"delegate_permission/common.handle_all_urls\\\"], " +
                "\\\"target\\\": { \\\"namespace\\\": \\\"web\\\", \\\"site\\\": \\\"$kopimewUrl\\\" } }]",
        )
    }

    buildFeatures { resValues = true }

    signingConfigs {
        create("release") {
            // provided by CI from GitHub secrets; never committed
            storeFile = file(System.getenv("KOPIMEW_KEYSTORE") ?: "release.p12")
            storePassword = System.getenv("KOPIMEW_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("KOPIMEW_KEY_ALIAS") ?: "kopimew"
            keyPassword = System.getenv("KOPIMEW_KEYSTORE_PASSWORD")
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
