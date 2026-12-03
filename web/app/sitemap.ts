import type { MetadataRoute } from "next";
import { listPosts } from "@/lib/blog";
import { listUseCases, shareImageFor } from "@/lib/use-cases";
import { hinglishHindi } from "@/lib/use-cases-hi";
import { siteUrl } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  const posts = listPosts();
  const latest = posts[0]?.date;
  return [
    { url: siteUrl, changeFrequency: "weekly", priority: 1 },
    { url: `${siteUrl}/use-cases`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${siteUrl}/how-it-compares`, changeFrequency: "monthly", priority: 0.7 },
    ...listUseCases().map((useCase) => ({
      url: `${siteUrl}/use-cases/${useCase.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.7,
      images: [`${siteUrl}${shareImageFor(useCase).url}`],
      ...(useCase.slug === hinglishHindi.slug && {
        alternates: { languages: { hi: `${siteUrl}${hinglishHindi.path}` } },
      }),
    })),
    {
      url: `${siteUrl}${hinglishHindi.path}`,
      changeFrequency: "monthly" as const,
      priority: 0.6,
      alternates: { languages: { en: `${siteUrl}${hinglishHindi.englishPath}` } },
    },
    { url: `${siteUrl}/blog`, lastModified: latest, changeFrequency: "weekly", priority: 0.7 },
    { url: `${siteUrl}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${siteUrl}/refund-policy`, changeFrequency: "yearly", priority: 0.3 },
    ...posts.map((post) => ({
      url: `${siteUrl}/blog/${post.slug}`,
      lastModified: post.date,
      changeFrequency: "monthly" as const,
      priority: 0.6,
      images: [`${siteUrl}${post.cover.src}`],
    })),
  ];
}
