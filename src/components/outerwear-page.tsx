import { JacketEstimate } from "@/components/team-estimate";
import css from "./sport-catalog.module.css";
import Image from "next/image";
import Link from "next/link";
import { ExpandableImage } from "@/components/expandable-image";
import { outerwearMinimum, outerwearPrice, type OuterwearPage } from "@/lib/outerwear-pages";

export function OuterwearPageTemplate({ page }: { page: OuterwearPage }) {
  const designHref = { pathname: "/design", query: { sport: `Team ${page.product}s` } };
  const site = "https://sluggerathletics.com";
  const url = `${site}/${page.slug}`;
  const schema = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      name: page.headline,
      description: page.description,
      image: `${site}${page.hero.src}`,
      provider: { "@id": `${site}/#business` },
      url,
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: site },
        { "@type": "ListItem", position: 2, name: "Team Uniforms", item: `${site}/team-uniforms` },
        { "@type": "ListItem", position: 3, name: page.headline, item: url },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: page.faqs.map(({ question, answer }) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text: answer },
      })),
    },
  ];

  return (
    <div>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
      <nav aria-label="Breadcrumb" className={`${css.inner} pt-6 flex flex-wrap gap-2 text-sm text-muted`}>
        <Link href="/" className="hover:text-brand">Home</Link>
        <span aria-hidden="true">/</span>
        <Link href="/team-uniforms" className="hover:text-brand">Team Uniforms</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page" className="text-foreground">{page.headline}</span>
      </nav>
      <header className={css.hero}>
        <div>
          <span className={css.eyebrow}>Team Outerwear · Ocala, FL · Ships Nationwide</span>
          <h1 className={css.title}>Custom Team <span>{page.headline.slice("Custom Team ".length)}</span></h1>
          <p className={css.intro}>{page.intro}</p>
          <div className={css.actions}>
            <Link href={designHref}>Start a free {page.product.toLowerCase()} design</Link>
            <a href="#styles">Compare styles</a>
          </div>
        </div>
        <figure className={css.product}>
          <Image src={page.hero.src} width={page.hero.width} height={page.hero.height} alt={page.hero.alt}
            preload sizes="(max-width:740px) 370px, (max-width:1250px) 42vw, 515px" />
          <figcaption><strong>Design concept</strong>Front and back in Slugger colors</figcaption>
        </figure>
      </header>
      <div className={css.strip}>
        <div className={css.facts}>
          {page.styles.map((style) => <p key={style.key}>{style.name} · {outerwearPrice(style.key)}</p>)}
          <p>{outerwearMinimum(page)}-piece minimum per design</p>
          <p>Free design proof</p>
        </div>
      </div>
      <div className={css.paper}>
        <div className={css.inner}>
          <section id="styles" className="scroll-mt-28">
            <h2 className="display text-3xl text-foreground">Styles &amp; pricing</h2>
            {page.slug === "custom-jackets" ? (
              <JacketEstimate minimum={outerwearMinimum(page)} styles={page.styles.flatMap(({ key, name, description }) =>
                key === "jacket" || key === "pullover" ? [{ key, name, description }] : [])} />
            ) : <div className="mt-5 grid gap-4 sm:grid-cols-2">
              {page.styles.map((style) => (
                <div key={style.key} className="rounded-md bg-white p-5">
                  <h3 className="display flex flex-wrap justify-between gap-3 text-xl text-foreground">{style.name}<span className="text-brand">{outerwearPrice(style.key)}</span></h3>
                  <p className="mt-2 text-muted">{style.description}</p>
                </div>
              ))}
            </div>}
            {page.slug === "custom-jackets" && (
              <div className="mt-5 border-l-4 border-brand pl-4">
                <h3 className="display text-foreground">Outfitting 12 players</h3>
                <p className="mt-1 text-foreground">
                  Twelve full-zip jackets cost <strong>{outerwearPrice("jacket", 12)}</strong>. Twelve quarter-zip pullovers cost <strong>{outerwearPrice("pullover", 12)}</strong> before tax and shipping.
                </p>
                <p className="mt-1 text-sm text-muted">For a matching set, send a photo of your jersey with your design request. Include any extra jackets for coaches in your count.</p>
              </div>
            )}
            <p className="mt-4 text-sm text-muted">Prices are per piece before tax and shipping. <Link className="text-brand hover:underline" href="/pricing">View pricing</Link></p>
          </section>

          <section className="mt-14 grid items-start gap-8 md:grid-cols-2">
            <div>
              <h2 className="display text-3xl text-foreground">Team {page.product} Examples</h2>
              <p className="mt-3 text-muted">{page.recommendation}</p>
              <h3 className="display mt-8 text-xl text-foreground">Choosing sizes</h3>
              <p className="mt-2 text-muted">{page.fit.text}</p>
              <Link href={page.fit.href} className="mt-3 inline-block text-brand hover:underline">{page.fit.label}</Link>
            </div>
            <div id={page.slug === "custom-jackets" ? "full-zip-example" : undefined} className={page.photos.length > 1 ? "grid grid-cols-2 gap-3" : page.slug === "custom-jackets" ? "scroll-mt-32" : ""}>
              {page.photos.map(({ src, alt }) => (
                <div key={src} className={page.photos.length > 1 ? "relative aspect-[3/4] bg-steel" : "relative aspect-[4/3] bg-steel"}>
                  <ExpandableImage src={src} alt={alt} imgClassName="object-contain" sizes="(max-width: 768px) 100vw, 520px" />
                </div>
              ))}
            </div>
          </section>

        </div>
      </div>

      <section className={`${css.inner} mt-12`}>
        <h2 className="display text-3xl text-foreground">Custom {page.product} Questions</h2>
        <div className={css.questions}>
          {page.faqs.map(({ question, answer }) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
        <div className={css.more}>
          <Link href={page.related.href} className="hover:underline">{page.related.title}</Link>
          <Link href="/team-stores" className="hover:underline">Explore team stores</Link>
          <Link href="/shipping" className="hover:underline">Production and shipping</Link>
        </div>
        <Link href={designHref} className={`${css.primary} mt-6`}>Start a Free Design</Link>
      </section>
    </div>
  );
}
