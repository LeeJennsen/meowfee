import java.net.URI

// meowfee for Android: a Trusted Web Activity. The app is a thin shell that opens
// the meowfee server in Chrome, full screen, with the PWA's notifications, camera,
// microphone and location. Everything else is the web app itself.
plugins {
    id("com.android.application")
}

// The address baked into the app (override: -PmeowfeeUrl=https://...)
val meowfeeUrl: String = providers.gradleProperty("meowfeeUrl").getOrElse("https://meowfee.tail9f2b42.ts.net").trimEnd('/')
val meowfeeHost: String = URI(meowfeeUrl).host

android {
    namespace = "com.leejennsen.meowfee"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.leejennsen.meowfee"
        minSdk = 24   // Android 7.0+, required by androidbrowserhelper
        targetSdk = 36
        versionCode = providers.gradleProperty("versionCode").getOrElse("1").toInt()
        versionName = providers.gradleProperty("versionName").getOrElse("dev")
        manifestPlaceholders["meowfeeHost"] = meowfeeHost
        manifestPlaceholders["meowfeeUrl"] = "$meowfeeUrl/"
        // must match /.well-known/assetlinks.json on the server (both directions verified)
        resValue(
            "string", "asset_statements",
            "[{ \\\"relation\\\": [\\\"delegate_permission/common.handle_all_urls\\\"], " +
                "\\\"target\\\": { \\\"namespace\\\": \\\"web\\\", \\\"site\\\": \\\"$meowfeeUrl\\\" } }]",
        )
    }

    buildFeatures { resValues = true }

    signingConfigs {
        create("release") {
            // provided by CI from GitHub secrets; never committed
            storeFile = file(System.getenv("MEOWFEE_KEYSTORE") ?: "release.p12")
            storePassword = System.getenv("MEOWFEE_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("MEOWFEE_KEY_ALIAS") ?: "meowfee"
            keyPassword = System.getenv("MEOWFEE_KEYSTORE_PASSWORD")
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
