// Dependency locking: every resolved version is pinned in gradle.lockfile /
// app/gradle.lockfile (and the plugin classpath in buildscript-gradle.lockfile),
// so a build cannot pick up a different version on its own (SonarQube S8569).
// After changing gradle/libs.versions.toml, refresh the locks with:
//   ./gradlew.bat dependencies :app:dependencies buildEnvironment --write-locks
buildscript {
    configurations.classpath {
        resolutionStrategy.activateDependencyLocking()
    }
}

plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
    alias(libs.plugins.kotlin.serialization) apply false
    alias(libs.plugins.google.services) apply false
    alias(libs.plugins.firebase.crashlytics) apply false
    alias(libs.plugins.detekt) apply false
    alias(libs.plugins.ktlint) apply false
}

allprojects {
    dependencyLocking {
        lockAllConfigurations()
    }
}
