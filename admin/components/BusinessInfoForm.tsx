'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';

import { AppIconSection } from '@/components/AppIconSection';
import { Spinner, useActionNotice } from '@/components/ActionNotice';
import { isSupabaseConfigured } from '@/config/env';
import { updateBusinessBranding, updateBusinessInfo } from '@/services/business-actions';
import { uploadBusinessLogo } from '@/services/storage';
import { createBrowserSupabaseClient } from '@/services/supabase/browser';
import type { Business } from '@/types/business';

export function BusinessInfoForm({ business }: { business: Business }) {
  const router = useRouter();
  const notice = useActionNotice();
  const [name, setName] = useState(business.business_name);
  const [phone, setPhone] = useState(business.phone ?? '');
  const [email, setEmail] = useState(business.email ?? '');
  const [address, setAddress] = useState(business.address ?? '');
  const [gstin, setGstin] = useState((business.gstin ?? '').toUpperCase());
  const [description, setDescription] = useState(business.description ?? '');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState(business.logo_url ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!isSupabaseConfigured) {
      setError('Connect Supabase to save business info.');
      return;
    }

    if (!name.trim()) {
      setError('Business name is required.');
      return;
    }
    if (!phone.trim()) {
      setError('Phone is required.');
      return;
    }
    const gstinValue = gstin.trim().toUpperCase();
    if (gstinValue && (gstinValue.length !== 15 || !/^[0-9A-Z]{15}$/.test(gstinValue))) {
      setError('GSTIN must be exactly 15 letters or digits, or leave it blank.');
      return;
    }

    setSubmitting(true);
    const infoResult = await updateBusinessInfo({
      businessId: business.id,
      name,
      phone,
      email,
      address,
      gstin: gstinValue,
      description,
    });
    if (infoResult.error) {
      setError(infoResult.error);
      setSubmitting(false);
      return;
    }

    if (logoFile) {
      const supabase = createBrowserSupabaseClient();
      if (!supabase) {
        setError('Supabase is not configured.');
        setSubmitting(false);
        return;
      }
      try {
        const logoUrl = await uploadBusinessLogo(supabase, business.id, logoFile);
        const brandingResult = await updateBusinessBranding({
          businessId: business.id,
          logoUrl,
          bannerUrl: business.banner_url,
        });
        if (brandingResult.error) {
          setError(brandingResult.error);
          setSubmitting(false);
          return;
        }
        setLogoFile(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not upload the shop logo.');
        setSubmitting(false);
        return;
      }
    }

    notice.show('Saved successfully');
    router.push('/');
  }

  const fieldClass = 'w-full rounded-lg border border-stone-300 px-3 py-2';

  return (
    <form onSubmit={onSubmit} className="max-w-xl space-y-4 rounded-xl border border-stone-200 bg-white p-4 sm:p-6">
      <h2 className="text-xl font-semibold">Shop profile</h2>
      <p className="text-sm text-stone-600">
        The logo appears on the customer welcome screen and prints on the delivery bill. Crop an app icon from the logo
        for the next customer app build.
      </p>
      <div>
        <span className="mb-1 block font-medium">Logo</span>
        <div className="flex items-center gap-4">
          {logoPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoPreview} alt="" className="h-20 w-20 rounded-full border border-stone-200 object-cover" />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-full border border-dashed border-stone-300 text-xs text-stone-500">
              No logo
            </div>
          )}
          <div>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0] ?? null;
                setLogoFile(file);
                if (file) {
                  setLogoPreview(URL.createObjectURL(file));
                }
              }}
            />
            <button
              type="button"
              onClick={() => logoInputRef.current?.click()}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm font-medium"
            >
            Choose logo
          </button>
          </div>
        </div>
      </div>
      <AppIconSection
        businessId={business.id}
        logoSrc={logoPreview}
        appIconUrl={business.app_icon_url ?? null}
        notificationIconUrl={business.notification_icon_url ?? null}
      />
      <label className="block">
        <span className="mb-1 block font-medium">
          Business name <span className="text-red-700">*</span>
        </span>
        <input
          required
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          className={fieldClass}
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">
          Phone <span className="text-red-700">*</span>
        </span>
        <input
          required
          value={phone}
          onChange={(event) => {
            setPhone(event.target.value);
          }}
          className={fieldClass}
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">Email</span>
        <input
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
          className={fieldClass}
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">Address</span>
        <textarea
          value={address}
          onChange={(event) => {
            setAddress(event.target.value);
          }}
          className={fieldClass}
          rows={3}
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">
          GSTIN <span className="font-normal text-stone-400">(optional)</span>
        </span>
        <span className="mb-1 block text-sm text-stone-600">
          15 characters. Printed on the delivery bill when set; leave blank to keep the current bill layout.
        </span>
        <input
          value={gstin}
          onChange={(event) => {
            setGstin(event.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 15));
          }}
          maxLength={15}
          autoComplete="off"
          spellCheck={false}
          placeholder="15-character GSTIN"
          className={`${fieldClass} font-mono tracking-wide uppercase`}
        />
      </label>
      <label className="block">
        <span className="mb-1 block font-medium">Description</span>
        <span className="mb-1 block text-sm text-stone-600">
          Shown under the shop name on the customer welcome screen.
        </span>
        <textarea
          value={description}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
          className={fieldClass}
          rows={4}
        />
      </label>
      {error ? <p className="text-red-700">{error}</p> : null}
      <button
        type="submit"
        disabled={submitting}
        aria-busy={submitting}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-60 sm:w-auto"
      >
        {submitting ? <Spinner /> : null}
        {submitting ? 'Saving…' : 'Save'}
      </button>
    </form>
  );
}
