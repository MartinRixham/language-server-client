ThisBuild / scalaVersion := "2.13.16"

lazy val core = project
  .settings(libraryDependencies += "org.scalameta" %% "munit" % "1.0.4" % Test)

lazy val loud = project.dependsOn(core)
