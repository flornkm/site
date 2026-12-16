import { Small } from "@flornkm/ui/typography/text";
import { H5 } from "@flornkm/ui/typography/heading";
import { absoluteUrl, canonicalLink } from "@/lib/site";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/imprint")({
  head: () => ({
    meta: [
      { title: "Imprint ‹ Florian Kiem" },
      { name: "description", content: "The usual imprint page." },
      { property: "og:title", content: "Imprint" },
      { property: "og:description", content: "The usual imprint page." },
      { property: "og:image", content: absoluteUrl("/api/og?title=Imprint") },
      { name: "twitter:title", content: "Imprint" },
      { name: "twitter:description", content: "The usual imprint page." },
      { name: "twitter:image", content: absoluteUrl("/api/og?title=Imprint") },
    ],
    links: [canonicalLink("/imprint")],
  }),
  component: ImprintPage,
});

function ImprintPage() {
  return (
    <div className="grid grid-cols-9 gap-x-6">
      <section className="col-start-1 col-span-9 md:col-start-3 md:col-span-3 lg:col-span-2">
        <H5 as="h2" className="mb-4">
          Imprint
        </H5>
        <Small>
          Florian Kiem <br />
          IFZA Business Park, DDP <br />
          63615 - 001, Dubai <br />
          UAE <br />
        </Small>
        <H5 as="h2" className="mt-12 mb-4">
          Rights
        </H5>
        <Small>
          All writing, images, code, and the design of this site are copyright Florian Kiem.
          Reproduction, text and data mining, and the use of any part of this site for training AI
          models are not permitted without written permission. Reach out via hello@floriankiem.com.
        </Small>
      </section>
    </div>
  );
}
