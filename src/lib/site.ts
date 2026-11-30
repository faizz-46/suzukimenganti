// Per-request site context shared by the layout and components (one settings query per render).
import { getSiteSettings, type Person, type SettingImage, type SiteSettings } from './repo/public';

export type SiteContext = SiteSettings & {
  /** Verified WhatsApp Business number, digits only. */
  whatsapp?: string;
  /** Sales Head profile once it is visible and complete. */
  salesProfile?: Person;
  preview: boolean;
  indexable: boolean;
  today: string;
};

/** Settings images (logo, share image, portrait) are public only when approved, unless previewing. */
export const settingImageVisible = (image: SettingImage | undefined, preview: boolean): image is SettingImage =>
  !!image && (image.rights === 'approved' || preview);

async function load(locals: App.Locals): Promise<SiteContext> {
  const settings = await getSiteSettings();
  const { business, profile } = settings;
  const whatsapp = business.whatsapp?.verified && business.whatsapp.source && /^[1-9]\d{7,14}$/.test(business.whatsapp.number)
    ? business.whatsapp.number : undefined;
  const salesProfile = profile.visible && (locals.preview || (profile.source && profile.name && profile.title && profile.introduction))
    ? profile : undefined;
  return { ...settings, whatsapp, salesProfile, preview: locals.preview, indexable: locals.indexable, today: locals.today };
}

export function siteContext(locals: App.Locals): Promise<SiteContext> {
  locals.site ??= load(locals);
  return locals.site;
}
