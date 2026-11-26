import type { Metadata } from "next";
import { Landing } from "@/components/landing";
import { publicSiteSettings } from "@/lib/server-settings";
import { JsonLd, homeJsonLd } from "@/lib/seo";
/* Canonical lives on the home page only so blog pages never inherit it. */
export const metadata: Metadata = { alternates: { canonical: "/" } };
export const dynamic = "force-dynamic";
export default function Home() {
  const { signupAvailable } = publicSiteSettings();
  return (
    <>
      <JsonLd data={homeJsonLd()} />
      <Landing signupAvailable={signupAvailable} />
    </>
  );
}
