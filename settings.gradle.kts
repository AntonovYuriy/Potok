plugins {
    // Downloads the JDK the toolchain asks for when the machine has none,
    // so the gate runner does not need Java 25 preinstalled.
    id("org.gradle.toolchains.foojay-resolver-convention") version "1.0.0"
}

rootProject.name = "potok"
