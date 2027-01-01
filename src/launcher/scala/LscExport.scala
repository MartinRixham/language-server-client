import sbt._
import sbt.Keys._

import java.io.FileOutputStream
import java.util.zip.{ZipEntry, ZipOutputStream}

// Writes what Metals needs to know of a build to the file that LSC_OUTPUT names.
object LscExport extends AutoPlugin {
  override def trigger = allRequirements

  private def quote(text: String): String = text.flatMap {
    case c if c == '"' || c == '\\' || c < ' ' => "\\u%04x".format(c.toInt)
    case c => c.toString
  }.mkString("\"", "", "\"")

  private def list(items: Seq[String]): String = items.distinct.map(quote).mkString("[", ",", "]")

  private def zip(directory: File, output: File): Unit = {
    val root = directory.toPath
    IO.createDirectory(output.getParentFile)
    val stream = new ZipOutputStream(new FileOutputStream(output))

    val files = (directory ** "*").get().filter(_.isFile)

    try files.foreach { file =>
      stream.putNextEntry(new ZipEntry(root.relativize(file.toPath).toString))
      stream.write(IO.readBytes(file))
      stream.closeEntry()
    } finally stream.close()
  }

  private val exportAll = Command.command("lscExport") { (state: State) =>
    val extracted = Project.extract(state)
    val structure = extracted.structure
    val root = new File(sys.env("LSC_ROOT")).toPath
    val modules = scala.collection.mutable.LinkedHashMap.empty[String, (File, Option[File])]
    var failed = false

    def attempt[A](what: String, otherwise: A)(make: => A): A =
      try make
      catch { case error: Exception =>
        state.log.error(s"$what: $error")
        failed = true
        otherwise
      }

    // There are others for what sbt itself uses.
    val used = Set("compile", "runtime", "provided", "optional", "test")

    def jars(report: UpdateReport): Seq[(ModuleID, Artifact, File)] = for {
      configuration <- report.configurations if used(configuration.configuration.name)
      module <- configuration.modules
      (artifact, file) <- module.artifacts
    } yield (module.module, artifact, file)

    val isScala3 = structure.allProjectRefs.filter(ref => extracted.get(ref / scalaVersion).startsWith("3")).toSet

    def dependenciesOf(ref: ProjectRef): Seq[ProjectRef] =
      Project.getProject(ref, structure).toSeq.flatMap(_.dependencies).map(_.project)

    def withAllDependencies(ref: ProjectRef): Seq[ProjectRef] =
      (ref +: dependenciesOf(ref).flatMap(withAllDependencies)).distinct

    // Scala 3's compiler cannot find what is in the project from its source, as
    // Scala 2's can, so it has to be given what it compiles to.
    val compiled = isScala3.toSeq.flatMap(withAllDependencies).distinct.flatMap { ref =>
      val output = new File(new File(sys.env("LSC_OUTPUT")).getParentFile, s"classes/${ref.project}.jar")

      try {
        extracted.runTask(ref / Compile / compile, state)
        zip(extracted.get(ref / Compile / classDirectory), output)
      } catch { case error: Exception => state.log.warn(s"${ref.project}: $error") }

      // It may be there from before, if it does not compile now.
      if (output.exists) Some(ref -> (s"lsc.project:${ref.project}:1" -> output)) else None
    }.toMap
    compiled.values.foreach { case (id, file) => modules(id) = (file, None) }

    val namespaces = structure.allProjectRefs.map { ref =>
      val name = ref.project
      val sources = Seq(Compile, Test).flatMap { in =>
        attempt(name, Seq.empty[File])(extracted.get(ref / in / unmanagedSourceDirectories))
      }.map(_.toPath).filter(_.startsWith(root)).map(path => root.relativize(path).toString)
      val options = attempt(name, Seq.empty[String])(
        extracted.runTask(ref / Compile / scalacOptions, state)._2.map(_.toString))
      val libraries = attempt(name, Seq.empty[(ModuleID, Artifact, File)])(jars(extracted.runTask(ref / update, state)._2))
      // Not every library publishes these.
      val texts = try jars(extracted.runTask(ref / updateClassifiers, state)._2)
        .filter(_._2.classifier.exists(_ == "sources"))
        .map { case (module, _, file) => (module.organization, module.name, module.revision) -> file }.toMap
      catch { case _: Exception => Map.empty[(String, String, String), File] }

      val ids = libraries.filter(each => each._3.getName.endsWith(".jar") && !each._2.classifier.exists(_ == "sources")
        && !each._2.classifier.exists(_ == "javadoc")).map { case (module, _, file) =>
        val id = s"${module.organization}:${module.name}:${module.revision}"
        modules.getOrElseUpdate(id, (file, texts.get((module.organization, module.name, module.revision))))
        id
      }
      val classes = if (isScala3(ref)) withAllDependencies(ref).flatMap(compiled.get).map(_._1) else Nil

      s"""${quote(name)}:{"sources":${list(sources)},"scalacOptions":${list(options)},"javacOptions":[],""" +
        s""""dependencyModules":${list(classes ++ ids)},"scalaVersion":${quote(extracted.get(ref / scalaVersion))},""" +
        s""""dependsOn":${list(dependenciesOf(ref).map(_.project))}}"""
    }

    val described = modules.map { case (id, (jar, text)) =>
      s"""{"id":${quote(id)},"jar":${quote(jar.toURI.toString)}""" +
        text.fold("")(file => s""","sources":${quote(file.toURI.toString)}""") + "}"
    }
    IO.write(new File(sys.env("LSC_OUTPUT")),
      s"""{"dependencyModules":${described.mkString("[", ",\n", "]")},"namespaces":${namespaces.mkString("{", ",\n", "}")}}""")

    if (failed) state.fail else state
  }

  override def globalSettings = Seq(commands += exportAll)
}
