import { useEffect, useState } from 'react';
import { t } from '@/lib/i18n';
import { Sheet } from '@/ui/Sheet';

const TITLES = { privacy: 'Privacy', terms: 'Terms' };

/** Shows the same page that the store listings link to, so there is only one text to keep up to date. */
export function Legal({ page, onBack }: { page: keyof typeof TITLES; onBack: () => void }) {
  const [html, setHtml] = useState('');
  useEffect(() => {
    void fetch(`/${page}.html`).then((r) => r.text()).then((text) => setHtml(new DOMParser().parseFromString(text, 'text/html').querySelector('main')!.innerHTML));
  }, [page]);
  return <Sheet title={t(TITLES[page])} onBack={onBack}><div className="legal" dangerouslySetInnerHTML={{ __html: html }} /></Sheet>;
}
