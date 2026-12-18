/* One place for the facts search engines and link previews read about the
   site, so titles, descriptions and structured data never drift apart. */
import { faqs } from "./site-copy";
import type { BlogPost } from "./blog";
import { shareImageFor, type UseCase } from "./use-cases";

export const siteUrl = "https://tryreweave.app";
export const siteName = "Reweave";

/** Shown as the blue link in search results (keep under ~60 characters). */
export const siteTitle = "Reweave: AI memory for your meetings and conversations";

/** Shown under the link in search results (keep under ~160 characters). */
export const siteDescription =
  "Record meetings and in-person conversations, then ask what was decided, promised or changed. Reweave finds the answer and shows where it came from.";

export const ogImage = {
  url: "/og-image.png",
  width: 1200,
  height: 630,
  alt: "Reweave: the stories woven through your conversations",
};

const logoUrl = `${siteUrl}/icon-512.png`;

/** The founder's public profiles, so search engines connect the brand to a real person. */
export const founder = {
  "@type": "Person",
  "@id": `${siteUrl}/#founder`,
  name: "Tushar Jain",
  url: `${siteUrl}/blog`,
  sameAs: [
    "https://x.com/tushar_jain_4",
    "https://medium.com/@tushar_jain_",
    "https://github.com/Tusharjain123",
  ],
};

/** Official Reweave profiles (Product Hunt, LinkedIn page, X account…). Add each one as it goes live. */
const brandProfiles: string[] = [];

const organization = {
  "@type": "Organization",
  "@id": `${siteUrl}/#organization`,
  name: siteName,
  alternateName: ["Reweave AI", "Reweave app", "tryreweave", "Memory AI"],
  url: siteUrl,
  logo: { "@type": "ImageObject", url: logoUrl, width: 512, height: 512 },
  founder,
  ...(brandProfiles.length ? { sameAs: brandProfiles } : {}),
};

/** Home page: who we are, the site, the app itself, and the FAQ. */
export function homeJsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      organization,
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url: siteUrl,
        name: siteName,
        /* People search the domain name too; telling Google it is our name
           helps it stop correcting "tryreweave" to another spelling. */
        alternateName: ["tryreweave", "tryreweave.app", "Reweave AI"],
        description: siteDescription,
        publisher: { "@id": `${siteUrl}/#organization` },
        inLanguage: "en",
      },
      {
        "@type": "SoftwareApplication",
        "@id": `${siteUrl}/#app`,
        name: siteName,
        url: siteUrl,
        description: siteDescription,
        applicationCategory: "ProductivityApplication",
        operatingSystem: "Android, macOS, Linux",
        publisher: { "@id": `${siteUrl}/#organization` },
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
          description: "Free to start with 5,000 free tokens and prepaid top-ups. Reweave Pro adds cloud sync, the Google Meet bot, MCP connections and unlimited folders.",
        },
      },
      {
        "@type": "FAQPage",
        "@id": `${siteUrl}/#faq`,
        mainEntity: faqs.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };
}

export function blogIndexJsonLd(posts: BlogPost[]) {
  return {
    "@context": "https://schema.org",
    "@type": "Blog",
    "@id": `${siteUrl}/blog#blog`,
    url: `${siteUrl}/blog`,
    name: `${siteName} Blog`,
    publisher: organization,
    blogPost: posts.map((post) => ({
      "@type": "BlogPosting",
      headline: post.title,
      url: `${siteUrl}/blog/${post.slug}`,
      datePublished: post.date,
    })),
  };
}

export function blogPostJsonLd(post: BlogPost) {
  const url = `${siteUrl}/blog/${post.slug}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": `${url}#post`,
        headline: post.title,
        description: post.description,
        url,
        mainEntityOfPage: url,
        image: `${siteUrl}${post.cover.src}`,
        datePublished: post.date,
        dateModified: post.date,
        author: post.author === founder.name ? founder : { "@type": "Person", name: post.author },
        publisher: organization,
        inLanguage: "en",
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
          { "@type": "ListItem", position: 2, name: "Blog", item: `${siteUrl}/blog` },
          { "@type": "ListItem", position: 3, name: post.title, item: url },
        ],
      },
    ],
  };
}

/** /use-cases: a collection page listing every use case. */
export function jsonLdForUseCaseIndex(useCases: UseCase[]) {
  const url = `${siteUrl}/use-cases`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        "@id": `${url}#page`,
        url,
        name: "Reweave use cases",
        description: "Who Reweave is for, and how it fits the conversations they have every week.",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#app` },
        inLanguage: "en",
        mainEntity: {
          "@type": "ItemList",
          itemListElement: useCases.map((useCase, index) => ({
            "@type": "ListItem",
            position: index + 1,
            name: useCase.name,
            url: `${siteUrl}/use-cases/${useCase.slug}`,
          })),
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
          { "@type": "ListItem", position: 2, name: "Use cases", item: url },
        ],
      },
    ],
  };
}

/** One use case: the page, its breadcrumb trail and its FAQ. */
export function jsonLdForUseCase(useCase: UseCase) {
  const url = `${siteUrl}/use-cases/${useCase.slug}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        url,
        name: useCase.title,
        description: useCase.metaDescription,
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#app` },
        audience: { "@type": "Audience", audienceType: useCase.audience },
        keywords: useCase.keyword,
        primaryImageOfPage: { "@type": "ImageObject", url: `${siteUrl}${shareImageFor(useCase).url}`, width: 1200, height: 630 },
        inLanguage: "en",
        publisher: organization,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
          { "@type": "ListItem", position: 2, name: "Use cases", item: `${siteUrl}/use-cases` },
          { "@type": "ListItem", position: 3, name: useCase.name, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: useCase.faqs.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };
}

/** /how-it-compares: the explainer page and its FAQ. */
export function jsonLdForComparePage({ title, description, faqs }: { title: string; description: string; faqs: { q: string; a: string }[] }) {
  const url = `${siteUrl}/how-it-compares`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        url,
        name: title,
        description,
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#app` },
        inLanguage: "en",
        publisher: organization,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
          { "@type": "ListItem", position: 2, name: "How it compares", item: url },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        mainEntity: faqs.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };
}

/** Hindi edition of a use case: same shape as the English page, marked as Hindi. */
export function jsonLdForHindiPage(page: {
  path: string;
  englishPath: string;
  title: string;
  metaDescription: string;
  name: string;
  faqs: { q: string; a: string }[];
}) {
  const url = `${siteUrl}${page.path}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebPage",
        "@id": `${url}#page`,
        url,
        name: page.title,
        description: page.metaDescription,
        inLanguage: "hi",
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#app` },
        workTranslation: { "@id": `${siteUrl}${page.englishPath}#page` },
        publisher: organization,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "होम", item: siteUrl },
          { "@type": "ListItem", position: 2, name: "Use cases", item: `${siteUrl}/use-cases` },
          { "@type": "ListItem", position: 3, name: page.name, item: url },
        ],
      },
      {
        "@type": "FAQPage",
        "@id": `${url}#faq`,
        inLanguage: "hi",
        mainEntity: page.faqs.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };
}

/** Renders structured data. "<" is escaped so copy can never close the tag. */
export function JsonLd({ data }: { data: object }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
