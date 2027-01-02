ThisBuild / scalaVersion := "2.13.16"

lazy val root = (project in file("."))
  .settings(
    name := "greeter",
    libraryDependencies += "org.scalameta" %% "munit" % "1.0.4" % Test
  )
