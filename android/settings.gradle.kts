pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
        // Required by MSAL (com.microsoft.device.display:display-mask)
        maven("https://pkgs.dev.azure.com/MicrosoftDeviceSDK/DuoSDK-Public/_packaging/Duo-SDK-Feed/maven/v1")
    }
}

rootProject.name = "GbAttivita"
include(":app", ":core")

// Temporary CI diagnostics: surface the build failure as an annotation.
gradle.buildFinished {
    failure?.let { f ->
        var cause: Throwable? = f
        while (cause != null) {
            val msg = (cause.message ?: cause.toString()).replace("%", "%25").replace("\n", " | ")
            println("::error::BUILD FAILURE: $msg")
            cause = cause.cause
        }
    }
}
