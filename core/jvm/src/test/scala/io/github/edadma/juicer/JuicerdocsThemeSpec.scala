package io.github.edadma.juicer

import java.nio.file.{Files, Path as JPath, Paths}

import org.scalatest.flatspec.AnyFlatSpec
import org.scalatest.matchers.should.Matchers

/** Builds small sites with the bundled juicerdocs theme and checks the markup
  * its templates write. What the stylesheet and script do in a browser is not
  * covered here.
  *
  * JVM-only because it copies the theme, images included, out of the
  * repository's `docs/themes`, found by walking up from the working directory.
  */
class JuicerdocsThemeSpec extends AnyFlatSpec with Matchers with JuicerTestSupport {

  private val themes: JPath =
    Iterator
      .iterate(Paths.get("").toAbsolutePath)(_.getParent)
      .takeWhile(_ != null)
      .map(_.resolve("docs/themes"))
      .find(p => Files.isDirectory(p.resolve("juicerdocs")))
      .getOrElse(sys.error("docs/themes/juicerdocs not found above the working directory"))

  private def stageSite(config: String = "", top: String = ""): Unit = {
    for (theme <- List("juicercommon", "juicerdocs")) {
      val from   = themes.resolve(theme)
      val to     = Paths.get(src.toString, "themes", theme)
      val stream = Files.walk(from)

      try
        stream.forEach { p =>
          val target = to.resolve(from.relativize(p).toString)

          if (Files.isDirectory(p)) Files.createDirectories(target)
          else Files.copy(p, target)
        }
      finally stream.close()
    }

    writeAt(
      "site.toml",
      s"""title = "S"
         |baseURL = "http://x.org/sub/"
         |htmlDir = ""
         |theme = "juicerdocs"
         |headingShift = 0
         |$top
         |[juicerdocs]
         |$config
         |""".stripMargin,
    )
    page("content/_index.md", "Root")
    page("content/guide/_index.md", "Guide")
    page("content/guide/start.md", "Starting")
    page("content/ref/_index.md", "Reference")
    page("content/ref/cli.md", "The CLI")
  }

  private def page(path: String, title: String, frontmatter: String = ""): Unit =
    writeAt(path, s"---\ntitle: $title\n$frontmatter---\n\n## First heading\n\nBody\n")

  private def sidebar(html: String): String = {
    val from = html.indexOf("<nav id=\"juicerdocs-sidebar\"")

    html.substring(from, html.indexOf("</nav>", from)).replaceAll(">\\s+<", "><")
  }

  private def editLinks(html: String): List[String] =
    """<a href="([^"]*)" class="juicerdocs-edit-link"""".r.findAllMatchIn(html).map(_.group(1)).toList

  "the juicerdocs sidebar" should "follow the content tree when `nav` is not set" in {
    stageSite()
    build()

    val nav = sidebar(out("ref/cli/index.html"))

    nav should include("""<a href="/sub/guide/" data-juicerdocs-nav-link class="juicerdocs-nav-heading">Guide</a>""")
    nav should include("""<a href="/sub/ref/cli/" data-juicerdocs-nav-link class="juicerdocs-nav-link">The CLI</a>""")
  }

  it should "arrive with nothing hidden, so it is complete without JavaScript" in {
    stageSite()
    build()

    val nav = sidebar(out("ref/cli/index.html"))

    nav should not include "hidden"
    nav should not include "<button"
    nav should not include "aria-expanded"
  }

  it should "render `nav` in its own order, with labels, titles and explicit labels" in {
    stageSite(top =
      """nav = ["ref/cli.md", "Learn & do", "guide/start.md", { "All of it" = "guide/_index.md" }, "Empty"]""",
    )
    build()

    val nav = sidebar(out("ref/cli/index.html"))

    nav should include(
      """<li class="juicerdocs-nav-section"><ul class="juicerdocs-nav-children"><li>""" +
        """<a href="/sub/ref/cli/" data-juicerdocs-nav-link class="juicerdocs-nav-link">The CLI</a></li></ul></li>""" +
        """<li class="juicerdocs-nav-section"><span class="juicerdocs-nav-heading">Learn &amp; do</span>""" +
        """<ul class="juicerdocs-nav-children"><li>""" +
        """<a href="/sub/guide/start/" data-juicerdocs-nav-link class="juicerdocs-nav-link">Starting</a></li><li>""" +
        """<a href="/sub/guide/" data-juicerdocs-nav-link class="juicerdocs-nav-link">All of it</a></li></ul></li>""",
    )
    nav should not include ">Reference<"
    nav.split("<ul").length shouldBe nav.split("</ul>", -1).length
    nav.split("<li").length shouldBe nav.split("</li>", -1).length
  }

  it should "show a `nav` page moved by a permalink without a link rather than with a broken one" in {
    stageSite(top = "nav = [\"ref/cli.md\"]\n[permalinks]\nref = \"/elsewhere/:slug/\"")
    build()

    val nav = sidebar(out("guide/start/index.html"))

    nav should include("""<span class="juicerdocs-nav-link">ref/cli.md</span>""")
    nav should not include "/sub/ref/cli/"
  }

  it should "resolve `nav` paths of a default language served at the root" in {
    stageSite(top =
      "languages = [\"en\", \"fr\"]\ndefaultLanguage = \"en\"\ndefaultLanguageInRoot = true\n" +
        "nav = [\"en/a.md\", \"fr/a.md\"]",
    )
    for (l <- List("en", "fr")) {
      page(s"content/$l/_index.md", s"Home $l")
      page(s"content/$l/a.md", s"Page $l")
    }
    build()

    val nav = sidebar(out("a/index.html"))

    nav should include("""<a href="/sub/a/" data-juicerdocs-nav-link class="juicerdocs-nav-link">Page en</a>""")
    nav should include("""<a href="/sub/fr/a/" data-juicerdocs-nav-link class="juicerdocs-nav-link">Page fr</a>""")
  }

  "the edit link" should "be absent unless editURL is set" in {
    stageSite()
    build()

    editLinks(out("ref/cli/index.html")) shouldBe empty
  }

  it should "name the source file of a page and of a section" in {
    for (slash <- List("", "/")) {
      stageSite(config = s"""editURL = "https://h.org/edit/main/docs/content$slash"""")
      build()

      editLinks(out("ref/cli/index.html")) shouldBe List("https://h.org/edit/main/docs/content/ref/cli.md")
      editLinks(out("ref/index.html")) shouldBe List("https://h.org/edit/main/docs/content/ref/_index.md")
      afterEach()
      beforeEach()
    }
  }

  it should "be replaced or removed by a page's own editURL" in {
    stageSite(config = """editURL = "https://h.org/c/"""")
    page("content/ref/a.md", "A", "editURL: https://gen.org/a.txt\n")
    page("content/ref/b.md", "B", "editURL: false\n")
    build()

    editLinks(out("ref/a/index.html")) shouldBe List("https://gen.org/a.txt")
    editLinks(out("ref/b/index.html")) shouldBe empty
  }

  "a section card" should "show the icon its section names, and the default for none or an unknown one" in {
    val rocket  = """<path d="M9 15l-3-3"""
    val default = """<rect x="4" y="4" width="6.5""""

    stageSite()
    page("content/guide/_index.md", "Guide", "icon: rocket\n")
    page("content/odd/_index.md", "Odd", "icon: no-such-icon\n")
    build()

    val html = out("index.html")

    html.split("juicerdocs-card-icon", -1).length - 1 shouldBe 3
    html.split(java.util.regex.Pattern.quote(rocket), -1).length - 1 shouldBe 1
    html.split(java.util.regex.Pattern.quote(default), -1).length - 1 shouldBe 2
  }

  "the page chrome" should "be translated, the script's words included" in {
    stageSite(top = "languages = [\"en\", \"fr\"]\ndefaultLanguage = \"en\"")
    for (l <- List("en", "fr")) {
      page(s"content/$l/_index.md", "Home")
      page(s"content/$l/a.md", "A")
    }
    build()

    out("en/a/index.html") should include(""">On this page</p>""")
    out("en/a/index.html") should include("""data-copy="Copy"""")
    out("fr/a/index.html") should include(""">Sur cette page</p>""")
    out("fr/a/index.html") should include("""data-copy="Copier"""")
  }
}
