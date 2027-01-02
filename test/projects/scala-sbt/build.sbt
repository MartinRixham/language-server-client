ThisBuild / scalaVersion := "3.3.7"

lazy val root = (project in file("."))
  .settings(
    name := "greeter",
    libraryDependencies += "org.scalameta" %% "munit" % "1.0.4" % Test
  )
