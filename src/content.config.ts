import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const state = z.enum(['verified', 'review', 'draft']);
const date = z.iso.date();
const present = z.string().trim().min(1);
const https = z.url({ protocol: /^https?$/ });
const empty = (value: unknown): boolean => value == null || value === '' ||
  (typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(empty));
const optional = <T extends z.ZodType>(schema: T) => z.preprocess(value => empty(value) ? undefined : value, schema.optional());
const source = z.object({ url: https, checked: date, label: present });
const localMedia = z.string().regex(/^\/media\/[a-zA-Z0-9][a-zA-Z0-9/._-]*$/).refine(path => !path.includes('..') && !path.includes('//'));
const imagePath = localMedia.refine(path => /\.(?:webp|jpe?g|png|avif)$/i.test(path), 'Gunakan WebP, JPEG, PNG, atau AVIF.');
const media = z.preprocess(value => {
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  if (!record.src && !record.upload) return undefined;
  return { ...record, ...(record.upload ? { src: record.upload, mobileSrc: undefined } : {}) };
}, z.object({
  src: imagePath, mobileSrc: optional(imagePath), alt: present, width: z.number().int().positive(), height: z.number().int().positive(),
  rights: z.enum(['approved', 'reference']), caption: optional(present), credit: optional(present),
}).optional());
const mediaArray = z.array(media).default([]).transform(photos => photos.filter(photo => photo !== undefined));
const fact = z.object({ label: present, value: present });
const variant = z.object({ id: slug, name: present, transmission: present, features: z.array(fact).default([]), source });
const block = z.object({ heading: optional(present), paragraphs: z.array(present).min(1) });
const seoFields = { seoTitle: optional(present), metaDescription: optional(present) };
const src = (key: string) => glob({ base: `./src/content/${key}`, pattern: '*.json' });

const vehicles = defineCollection({
  loader: src('vehicles'),
  schema: z.object({
    name: present, category: present, description: present, overview: present,
    status: state, source, specSource: optional(source), hero: media, exterior: mediaArray, interior: mediaArray,
    specifications: z.array(fact).default([]), variants: z.array(variant).default([]),
    colours: z.array(z.object({ name: present, variantIds: z.array(slug), source })).default([]),
    brochure: z.preprocess(value => {
      if (!value || typeof value !== 'object') return value;
      const record = value as Record<string, unknown>;
      return record.upload || record.url ? { ...record, url: record.upload || record.url } : undefined;
    }, z.object({ label: present, url: localMedia.refine(path => /\.pdf$/i.test(path)), authorized: z.boolean(), source: optional(source) }).optional()),
    priority: z.preprocess(value => value ?? undefined, z.number().int().nonnegative().default(99)),
    featured: z.boolean().default(false), availability: optional(present), relatedArticles: z.array(slug).default([]),
    ...seoFields, inquiry: optional(present),
  }),
});
const amount = z.number().int().positive().max(10_000_000_000);
const prices = defineCollection({
  loader: src('prices'),
  schema: z.discriminatedUnion('status', [
    z.object({
      label: optional(present), vehicleId: slug, variantId: slug, transmission: optional(present), region: present,
      idr: amount, effective: date, expires: optional(date), status: z.literal('verified'), source, terms: optional(present),
    }),
    z.object({
      label: optional(present), status: z.literal('draft'), vehicleId: slug, variantId: optional(slug), transmission: optional(present),
      region: optional(present), idr: optional(amount), effective: optional(date), expires: optional(date), source: optional(source), terms: optional(present),
    }),
  ]),
});
const promotions = defineCollection({
  loader: src('promotions'),
  schema: z.object({
    title: present, description: present, status: state, vehicleIds: z.array(slug).default([]), artwork: media,
    starts: optional(date), expires: optional(date), terms: z.array(present).default([]), source: optional(source), inquiry: optional(present),
  }),
});
const articles = defineCollection({
  loader: src('articles'),
  schema: z.object({
    title: present, description: present, status: state, category: present, cover: media, social: media, published: optional(date),
    updated: optional(date), author: optional(present), ...seoFields, richBody: optional(present), body: z.array(block).default([]),
    inlineApproved: z.boolean().default(false), inquiry: optional(present),
    relatedArticles: z.array(slug).default([]), relatedVehicles: z.array(slug).default([]), sources: z.array(source).default([]),
  }),
});
const person = z.object({
  name: optional(present), title: optional(present), introduction: optional(present), experience: optional(present),
  portrait: media, source: optional(source), contact: optional(present), visible: z.boolean().default(false),
});
const showroom = z.object({ name: present, address: present, hours: z.array(present).min(1), mapUrl: https, phone: optional(present), source });
const business = defineCollection({
  loader: src('business'),
  schema: z.object({
    displayName: present, dealerName: present, publicationAuthorized: z.boolean().default(false), contactLabel: present,
    authorizationSource: optional(source), branding: optional(z.object({ emblem: media, dealershipMark: media })),
    whatsapp: z.preprocess(value => {
      if (!value || typeof value !== 'object') return value;
      const record = value as Record<string, unknown>;
      return record.number || record.verified ? value : undefined;
    }, z.object({ number: z.string().regex(/^[1-9]\d{7,14}$/), verified: z.boolean(), source: optional(source) }).optional()),
    profile: optional(person),
    showroom: z.preprocess(value => {
      if (!value || typeof value !== 'object') return value;
      const record = value as Record<string, unknown>;
      return record.name || record.address || !empty(record.source) ? value : undefined;
    }, showroom.optional()),
    heroes: optional(z.object({ desktop: media, mobile: media })),
    serviceAreas: z.array(z.object({ name: present, source })).default([]),
    socials: z.array(z.object({ label: present, url: https, source })).default([]),
  }),
});
const sections = z.object({
  catalogue: z.boolean().default(true), funding: z.boolean().default(true), promotions: z.boolean().default(true),
  profile: z.boolean().default(true), process: z.boolean().default(true), articles: z.boolean().default(true),
  faq: z.boolean().default(true), contact: z.boolean().default(true),
});
const homepage = defineCollection({
  loader: glob({ base: './src/content/settings', pattern: 'homepage.json' }),
  schema: z.object({
    headline: present, description: present, caption: optional(present), primaryCta: present, secondaryCta: present, contactCta: present,
    desktop: media, mobile: media, featuredVehicles: z.array(slug).default([]), featuredPromotion: optional(slug),
    featuredArticles: z.array(slug).default([]), sections,
  }),
});
const profile = defineCollection({
  loader: glob({ base: './src/content/settings', pattern: 'profile.json' }), schema: person,
});
const seo = defineCollection({
  loader: glob({ base: './src/content/settings', pattern: 'seo.json' }),
  schema: z.object({
    title: optional(present), description: optional(present), domain: optional(z.url({ protocol: /^https$/ })),
    social: media, index: z.boolean().default(true), analytics: optional(z.object({ provider: optional(present), measurementId: optional(present) })),
  }),
});
export const collections = { vehicles, prices, promotions, articles, business, homepage, profile, seo };
