import { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../types/expense';

interface PWAInstallButtonProps {
  lang: Language;
  variant?: 'compact' | 'settings';
}

export function PWAInstallButton({ lang, variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const labelInstall = lang === 'bn' ? 'অ্যাপ ইনস্টল করুন' : 'Install App';
  const labelCompact = lang === 'bn' ? 'ইনস্টল' : 'Install';
  const labelIOS = lang === 'bn' ? 'ফোনে ইনস্টল (iOS)' : 'Install on iOS';
  const labelGuide = lang === 'bn' ? 'ফোনে ইনস্টল করুন' : 'Install on Phone';

  if (variant === 'compact' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'compact' ? (
        <button
          type="button"
          onClick={handleClick}
          aria-label={isInstallable ? labelInstall : labelIOS}
          className="min-h-[34px] md:min-h-[38px] px-2.5 md:px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors shadow-xs"
        >
          <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{labelCompact}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={handleClick}
          className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          {isInstallable ? (
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span>{isInstallable ? labelInstall : isIOS ? labelIOS : labelGuide}</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pwa-guide-title"
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3
                  id="pwa-guide-title"
                  className="text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  {lang === 'bn'
                    ? 'My Pocket Money ফোনে ইনস্টল করুন'
                    : 'Install My Pocket Money'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label={lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
                <li>
                  {lang === 'bn'
                    ? 'Safari ব্রাউজারের নিচে Share (শেয়ার) আইকনে ট্যাপ করুন।'
                    : 'Tap the Share button in the Safari toolbar.'}
                </li>
                <li>
                  {lang === 'bn'
                    ? 'নিচে স্ক্রল করে "Add to Home Screen" বাটনে ট্যাপ করুন।'
                    : 'Scroll down and tap "Add to Home Screen".'}
                </li>
                <li>
                  {lang === 'bn'
                    ? 'উপরে ডানদিকে "Add" চাপলে অ্যাপটি হোম স্ক্রিনে ইনস্টল হয়ে যাবে।'
                    : 'Tap "Add" in the top-right corner to finish installing.'}
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                <p>
                  {lang === 'bn'
                    ? 'অ্যান্ড্রয়েড ফোনের Chrome ব্রাউজারে এই লিংকটি খুলে নিচের ধাপগুলো অনুসরণ করুন:'
                    : 'Open this app in Android Chrome and follow these quick steps:'}
                </p>
                <ol className="space-y-2 list-decimal list-inside">
                  <li>
                    {lang === 'bn'
                      ? 'Chrome-এর উপরে ডানদিকের মেনু (⋮) আইকনে ট্যাপ করুন।'
                      : 'Tap the Chrome menu (⋮) in the top-right corner.'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? '"Install app" অথবা "Add to Home screen" অপশনে ট্যাপ করুন।'
                      : 'Tap "Install app" or "Add to Home screen".'}
                  </li>
                  <li>
                    {lang === 'bn'
                      ? '"Install" নিশ্চিত করলে অ্যাপটি ফোনের অ্যাপ ড্রয়ারে যুক্ত হয়ে যাবে এবং অফলাইনেও চলবে।'
                      : 'Confirm "Install" to add it to your app drawer with offline support.'}
                  </li>
                </ol>
              </div>
            )}

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[42px] px-5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                {lang === 'bn' ? 'বুঝেছি' : 'Got it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
