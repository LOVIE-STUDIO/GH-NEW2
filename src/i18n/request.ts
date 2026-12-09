import { getRequestConfig, type RequestConfig } from 'next-intl/server';
import { cookies } from 'next/headers';
import { defaultLocale, LOCALE_COOKIE, locales, type Locale } from './config';
import { deepMergeMessages } from './mergeMessages';

export default getRequestConfig(async () => {
  const cookieStore = await cookies();
  const raw = cookieStore.get(LOCALE_COOKIE)?.value;
  const locale: Locale =
    raw && (locales as readonly string[]).includes(raw)
      ? (raw as Locale)
      : defaultLocale;

  const enMessages = (await import(`./en.json`)).default;
  const localeMessages = (await import(`./${locale}.json`).catch(() => import(`./en.json`))).default;

  return {
    locale,
    messages: deepMergeMessages(enMessages, localeMessages) as unknown as NonNullable<RequestConfig['messages']>,
  };
});
