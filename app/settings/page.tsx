"use client";

import { useSession } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import { Loading } from "@/components/ui/loading";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Settings, User, Shield, Bell, Moon, Sun, Monitor, CreditCard, Sparkles, Receipt, Scale } from "lucide-react";
import Link from "next/link";
import { supportedLocales } from "@/lib/i18n/config";
import { getSuggestedLanguageForCountry } from "@/lib/tax/default-categories";
import { useI18n } from "@/lib/i18n/provider";
import type { Locale } from "@/lib/i18n/config";
import { CountrySelector, CountrySupportBadge } from "@/components/tax/country-selector";
import { useTheme } from "@/components/providers/theme-provider";
import { AuthenticatedLayout } from "@/components/layout/authenticated-layout";
import { TwoFactorSettings } from "@/components/settings/two-factor-settings";
import { LoginHistory } from "@/components/settings/login-history";
import { AdvancedSecurityNote } from "@/components/settings/advanced-security-note";
import { PrivacyDataControls } from "@/components/settings/privacy-data-controls";
import {
  EMPTY_TAX_PROFILE,
  SteuerprofilForm,
  taxProfileFromSettings,
  taxProfileToPatch,
  type TaxProfileFormData,
} from "@/components/settings/steuerprofil-form";
import { PriorElsterUploadPanel } from "@/components/elster/prior-elster-upload-panel";
import toast from "react-hot-toast";

type SettingsFormState = TaxProfileFormData & {
  name: string;
  email: string;
  country: string;
  language: string;
  theme: string;
};

function SettingsPageContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const { t, setLocale } = useI18n();
  const { setTheme } = useTheme();
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState(
    tabFromUrl && tabFromUrl.length > 0 ? tabFromUrl : "profile"
  );
  const [isSaving, setIsSaving] = useState(false);
  const [isLoadingSettings, setIsLoadingSettings] = useState(true);

  useEffect(() => {
    if (tabFromUrl) setActiveTab(tabFromUrl);
  }, [tabFromUrl]);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [taxProfileSavedAt, setTaxProfileSavedAt] = useState<string | null>(null);
  const [profileRefreshNotice, setProfileRefreshNotice] = useState<string | null>(
    null
  );
  const [pendingReviewCount, setPendingReviewCount] = useState(0);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [intelligenceConsent, setIntelligenceConsent] = useState({
    personalizedHints: false,
    productImprovement: false,
  });
  const [intelligenceNoticeDe, setIntelligenceNoticeDe] = useState(
    "Optional: Personalisierte Orientierungshinweise aus deinen Belegen (Hilfsmittel, keine Steuerberatung)."
  );
  const [consentBusy, setConsentBusy] = useState(false);
  const settingsLoadedRef = useRef(false);
  const taxAutosaveRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const taxAutosaveSkipRef = useRef(true);
  const [formData, setFormData] = useState<SettingsFormState>({
    name: "",
    email: "",
    country: "DE",
    language: "de",
    theme: "system",
    ...EMPTY_TAX_PROFILE,
  });

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login");
    }
  }, [status, router]);

  useEffect(() => {
    if (status !== "authenticated") return;
    // Load once — avoid session object identity changes wiping in-progress edits
    if (settingsLoadedRef.current) return;

    const loadSettings = async () => {
      try {
        const response = await fetch("/api/user/settings");
        if (!response.ok) throw new Error("Failed to load settings");

        const data = await response.json();
        const tax = taxProfileFromSettings(data.settings || {});
        setFormData({
          name: data.settings.name || session?.user?.name || "",
          email: data.settings.email || session?.user?.email || "",
          country: data.settings.country || "DE",
          language: data.settings.language || "de",
          theme: data.settings.theme || "system",
          ...tax,
        });
        setTwoFactorEnabled(Boolean(data.settings.twoFactorEnabled));
        setProfileRefreshNotice(
          typeof data.settings.profileRefreshNotice === "string"
            ? data.settings.profileRefreshNotice
            : null
        );
        setPendingReviewCount(
          typeof data.provenance?.pendingReviewCount === "number"
            ? data.provenance.pendingReviewCount
            : 0
        );
        if (data.intelligenceConsent) {
          setIntelligenceConsent({
            personalizedHints: Boolean(
              data.intelligenceConsent.personalizedHints
            ),
            productImprovement: Boolean(
              data.intelligenceConsent.productImprovement
            ),
          });
        }
        if (typeof data.intelligenceConsentNoticeDe === "string") {
          setIntelligenceNoticeDe(data.intelligenceConsentNoticeDe);
        }
        settingsLoadedRef.current = true;

        if (data.settings.language) {
          setLocale(data.settings.language as Locale);
        }
        if (data.settings.theme) {
          setTheme(data.settings.theme);
        }
        setTimeout(() => {
          taxAutosaveSkipRef.current = false;
        }, 800);
      } catch {
        toast.error(t("settings.loadFailed"));
      } finally {
        setIsLoadingSettings(false);
      }
    };

    void loadSettings();
  }, [status, session?.user?.name, session?.user?.email, setLocale, setTheme, t]);

  const applyTaxProfileSettings = (
    settings: Record<string, unknown>,
    provenance?: { pendingReviewCount?: number }
  ) => {
    const tax = taxProfileFromSettings(settings);
    setFormData((current) => ({
      ...current,
      ...tax,
    }));
    if (typeof settings.profileRefreshNotice === "string") {
      setProfileRefreshNotice(settings.profileRefreshNotice);
    } else if (settings.profileRefreshNotice === null) {
      setProfileRefreshNotice(null);
    }
    if (typeof provenance?.pendingReviewCount === "number") {
      setPendingReviewCount(provenance.pendingReviewCount);
    }
  };

  const confirmAllProfileFields = useCallback(async () => {
    if (confirmBusy) return;
    setConfirmBusy(true);
    try {
      const response = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmAllProfileFields: true }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof data.error === "string" ? data.error : "Bestätigung fehlgeschlagen"
        );
      }
      if (data.settings) {
        applyTaxProfileSettings(data.settings, data.provenance);
      }
      setPendingReviewCount(data.provenance?.pendingReviewCount ?? 0);
      toast.success(
        "Alle Felder bestätigt — dürfen in ELSTER-/Berater-Pakete"
      );
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Bestätigung fehlgeschlagen"
      );
    } finally {
      setConfirmBusy(false);
    }
  }, [confirmBusy]);

  const dismissProfileRefreshNotice = useCallback(async () => {
    setProfileRefreshNotice(null);
    try {
      await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileRefreshNotice: null }),
      });
    } catch {
      /* non-fatal */
    }
  }, []);

  const saveTaxProfile = useCallback(
    async (silent = false) => {
      if (!silent) setIsSaving(true);
      try {
        const patch = taxProfileToPatch(formData);
        // Autosave: don't reject mid-typing of IdNr (must be 11 digits when complete)
        if (silent) {
          const id = typeof patch.idNr === "string" ? patch.idNr : "";
          const partnerId =
            typeof patch.partnerIdNr === "string" ? patch.partnerIdNr : "";
          if (id && id.replace(/\D/g, "").length !== 11) delete patch.idNr;
          if (partnerId && partnerId.replace(/\D/g, "").length !== 11) {
            delete patch.partnerIdNr;
          }
        }
        const response = await fetch("/api/user/settings", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            (data as { error?: string }).error || t("settings.saveFailed")
          );
        }
        // Keep local edits authoritative — only sync notice / timestamp from server
        // so a decrypt miss on PII never wipes fields the user just typed.
        if (!silent && (data as { settings?: Record<string, unknown> }).settings) {
          const server = (data as { settings: Record<string, unknown> }).settings;
          if (typeof server.profileRefreshNotice === "string") {
            setProfileRefreshNotice(server.profileRefreshNotice);
          } else if (server.profileRefreshNotice === null) {
            setProfileRefreshNotice(null);
          }
        }
        setTaxProfileSavedAt(new Date().toLocaleTimeString());
        if (!silent) toast.success(t("settings.saved"));
      } catch (error) {
        // Silent autosave must not spam toasts while the user is still typing
        if (!silent) {
          toast.error(
            error instanceof Error ? error.message : t("settings.saveFailed")
          );
        }
      } finally {
        if (!silent) setIsSaving(false);
      }
    },
    [formData, t]
  );

  const handleSaveTaxProfile = async () => {
    await saveTaxProfile(false);
  };

  // Autosave Steuerprofil so users don't lose data if they forget the button
  useEffect(() => {
    if (taxAutosaveSkipRef.current || isLoadingSettings) return;
    if (taxAutosaveRef.current) clearTimeout(taxAutosaveRef.current);
    taxAutosaveRef.current = setTimeout(() => {
      void saveTaxProfile(true);
    }, 800);
    return () => {
      if (taxAutosaveRef.current) clearTimeout(taxAutosaveRef.current);
    };
  }, [formData, isLoadingSettings, saveTaxProfile]);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const response = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          country: formData.country,
          language: formData.language,
          theme: formData.theme,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || "Failed to save settings");
      }

      setFormData((current) => ({
        ...current,
        name: data.settings.name ?? current.name,
        country: data.settings.country ?? current.country,
        language: data.settings.language ?? current.language,
        theme: data.settings.theme ?? current.theme,
      }));
      setLocale(data.settings.language as Locale);
      if (data.settings.theme) {
        setTheme(data.settings.theme);
      }
      toast.success(t("settings.saved"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("settings.saveFailed"));
    } finally {
      setIsSaving(false);
    }
  };

  const handleCountryChange = (country: string) => {
    const suggestedLanguage = getSuggestedLanguageForCountry(country);
    setFormData((current) => ({
      ...current,
      country,
      language: suggestedLanguage,
    }));
  };

  if (status === "loading" || isLoadingSettings) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loading variant="spinner" size="lg" text={t("common.loading")} />
      </div>
    );
  }

  if (status === "unauthenticated") {
    return null;
  }

  // WISO / NotebookLM stubs soft-hidden from settings tabs (URL /settings/integrations still works)
  const tabs = [
    { id: "profile", label: t("settings.profile"), icon: User },
    { id: "security", label: t("settings.security"), icon: Shield },
    { id: "privacy", label: t("settings.privacy"), icon: Scale },
    { id: "notifications", label: t("settings.notifications"), icon: Bell },
    { id: "taxProfile", label: t("settings.taxProfile"), icon: Receipt },
    { id: "preferences", label: t("settings.preferences"), icon: Settings },
    { id: "ai", label: t("settings.aiProviders"), icon: Sparkles },
    { id: "billing", label: t("settings.billing"), icon: CreditCard },
  ];

  return (
    <AuthenticatedLayout>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="container mx-auto px-4 py-8">
          <div className="max-w-4xl mx-auto">
            <div className="mb-8">
              <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">
                {t("settings.title")}
              </h1>
              <p className="text-gray-600 dark:text-gray-400">
                {t("settings.subtitle")}
              </p>
            </div>

            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-lg overflow-hidden">
              <div className="border-b border-gray-200 dark:border-gray-700">
                <div className="flex overflow-x-auto">
                  {tabs.map((tab) => {
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setActiveTab(tab.id)}
                        className={`flex items-center gap-2 px-6 py-4 border-b-2 transition-colors ${
                          activeTab === tab.id
                            ? "border-blue-600 text-blue-600 dark:text-blue-400"
                            : "border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200"
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                        <span className="font-medium">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-6">
                {activeTab === "profile" && (
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        {t("settings.fullName")}
                      </label>
                      <Input
                        value={formData.name}
                        onChange={(e) =>
                          setFormData({ ...formData, name: e.target.value })
                        }
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        {t("common.email")}
                      </label>
                      <Input
                        type="email"
                        value={formData.email}
                        disabled
                        className="bg-gray-50 dark:bg-gray-700"
                      />
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-2">
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                          {t("settings.taxCountry")}
                        </label>
                        <CountrySupportBadge country={formData.country} />
                      </div>
                      <CountrySelector
                        id="country"
                        mode="profile"
                        value={formData.country}
                        onChange={handleCountryChange}
                      />
                      <p className="mt-1 text-xs text-gray-500">
                        {t("settings.taxCountryHint")}
                      </p>
                    </div>
                    <Button variant="primary" onClick={handleSave} isLoading={isSaving}>
                      {t("common.save")}
                    </Button>
                  </div>
                )}

                {activeTab === "taxProfile" && (
                  <>
                    <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950/30 dark:text-blue-100">
                      <p className="mb-2">{t("grenzgaengerCheck.settingsBlurb")}</p>
                      <p className="mb-2 text-xs opacity-90">
                        Grenzgänger-Häkchen unten im Steuerprofil setzen; Jahreswerte
                        (Auslandseinkommen, Pendeln, DBA) im ELSTER-Assistenten erfassen.
                      </p>
                      <div className="flex flex-wrap gap-3">
                        <Link
                          href="/steuererklaerung?step=grenzgaenger"
                          className="font-medium text-blue-700 underline dark:text-blue-300"
                        >
                          Grenzgänger-Jahresdaten erfassen
                        </Link>
                        <Link
                          href="/grenzgaenger"
                          className="font-medium text-blue-700 underline dark:text-blue-300"
                        >
                          {t("grenzgaengerCheck.title")}
                        </Link>
                      </div>
                    </div>
                    {profileRefreshNotice && (
                      <div className="mb-4 flex flex-wrap items-start justify-between gap-2 rounded-lg border border-teal-400 bg-teal-50 px-4 py-3 text-sm font-medium text-teal-950 dark:border-teal-700 dark:bg-teal-950/40 dark:text-teal-100">
                        <span>
                          {profileRefreshNotice}. Status: zur Prüfung → erst nach
                          Bestätigung exportfähig. Felder bleiben immer editierbar.
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => void dismissProfileRefreshNotice()}
                        >
                          Hinweis schließen
                        </Button>
                      </div>
                    )}
                    {pendingReviewCount > 0 && (
                      <div className="mb-4 flex flex-wrap items-start justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100">
                        <span>
                          <strong>{pendingReviewCount}</strong> Feld(er){" "}
                          <strong>zur Prüfung</strong> — lokal übernommen, aber
                          noch nicht für ELSTER/Berater-Export. Speichern bestätigt
                          geänderte Felder; oder alle auf einmal:
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          disabled={confirmBusy}
                          onClick={() => void confirmAllProfileFields()}
                        >
                          Alle bestätigen
                        </Button>
                      </div>
                    )}
                    <div className="mb-6">
                      <PriorElsterUploadPanel
                        year={new Date().getFullYear() - 1}
                        belegeYear={new Date().getFullYear()}
                        onProfileUpdated={async () => {
                          try {
                            const response = await fetch("/api/user/settings");
                            if (!response.ok) return;
                            const data = await response.json();
                            applyTaxProfileSettings(data.settings || {});
                          } catch {
                            /* ignore reload errors */
                          }
                        }}
                      />
                    </div>
                    <SteuerprofilForm
                      formData={formData}
                      setFormData={(updater) =>
                        setFormData((current) => updater(current) as SettingsFormState)
                      }
                      onSave={handleSaveTaxProfile}
                      isSaving={isSaving}
                      savedAt={taxProfileSavedAt}
                    />
                  </>
                )}

                {activeTab === "preferences" && (
                  <div className="space-y-6">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        {t("settings.theme")}
                      </label>
                      <div className="grid grid-cols-3 gap-4">
                        {[
                          { value: "light", label: t("common.light"), icon: Sun },
                          { value: "dark", label: t("common.dark"), icon: Moon },
                          { value: "system", label: t("common.system"), icon: Monitor },
                        ].map((theme) => {
                          const Icon = theme.icon;
                          return (
                            <button
                              key={theme.value}
                              onClick={() => {
                                setFormData({ ...formData, theme: theme.value });
                                setTheme(theme.value as "light" | "dark" | "system");
                              }}
                              className={`p-4 border-2 rounded-lg text-center transition-colors ${
                                formData.theme === theme.value
                                  ? "border-blue-600 bg-blue-50 dark:bg-blue-900/20"
                                  : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600"
                              }`}
                            >
                              <Icon className="w-6 h-6 mx-auto mb-2 text-gray-600 dark:text-gray-400" />
                              <p className="text-sm font-medium text-gray-900 dark:text-white">
                                {theme.label}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                        {t("settings.language")}
                      </label>
                      <select
                        value={formData.language}
                        onChange={(e) =>
                          setFormData({ ...formData, language: e.target.value })
                        }
                        className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                      >
                        {supportedLocales.map((lang) => (
                          <option key={lang} value={lang}>
                            {t(`languages.${lang}`)}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 text-xs text-gray-500">
                        {t("settings.languageHint")}
                      </p>
                    </div>
                    <div className="rounded-lg border border-gray-200 dark:border-gray-700 p-4 space-y-3">
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                        Tax Intelligence (optional)
                      </h3>
                      <p className="text-xs text-gray-600 dark:text-gray-400">
                        {intelligenceNoticeDe}
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Document Intelligence bleibt Kern. Tax Intelligence
                        (Optimierer, Lernzentrum, Simulator) nur mit Einwilligung —
                        keine Steuerberatung, keine Garantie, kein Auto-ELSTER.
                      </p>
                      <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={intelligenceConsent.personalizedHints}
                          onChange={(e) =>
                            setIntelligenceConsent((c) => ({
                              ...c,
                              personalizedHints: e.target.checked,
                            }))
                          }
                        />
                        <span>
                          Tax Intelligence freischalten (inkl. personalisierte
                          Hinweise — Hilfsmittel)
                        </span>
                      </label>
                      <label className="flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={intelligenceConsent.productImprovement}
                          onChange={(e) =>
                            setIntelligenceConsent((c) => ({
                              ...c,
                              productImprovement: e.target.checked,
                            }))
                          }
                        />
                        <span>
                          Anonymisierte Signale zur Produktverbesserung erlauben
                        </span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={consentBusy}
                          isLoading={consentBusy}
                          onClick={async () => {
                            setConsentBusy(true);
                            try {
                              const res = await fetch("/api/user/settings", {
                                method: "PATCH",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({
                                  intelligenceConsent,
                                }),
                              });
                              const data = await res.json().catch(() => ({}));
                              if (!res.ok) {
                                throw new Error(
                                  typeof data.error === "string"
                                    ? data.error
                                    : "Speichern fehlgeschlagen"
                                );
                              }
                              if (data.intelligenceConsent) {
                                setIntelligenceConsent({
                                  personalizedHints: Boolean(
                                    data.intelligenceConsent.personalizedHints
                                  ),
                                  productImprovement: Boolean(
                                    data.intelligenceConsent.productImprovement
                                  ),
                                });
                              }
                              toast.success("Einwilligung gespeichert");
                            } catch (err) {
                              toast.error(
                                err instanceof Error
                                  ? err.message
                                  : "Speichern fehlgeschlagen"
                              );
                            } finally {
                              setConsentBusy(false);
                            }
                          }}
                        >
                          Einwilligung speichern
                        </Button>
                        <a
                          href="/tax-intelligence?tab=consent"
                          className="inline-flex items-center text-sm text-blue-700 underline dark:text-blue-300"
                        >
                          Granulare Zwecke / Widerruf → Meine Tax Intelligence
                        </a>
                      </div>
                    </div>
                    <Button variant="primary" onClick={handleSave} isLoading={isSaving}>
                      {t("settings.savePreferences")}
                    </Button>
                  </div>
                )}

                {activeTab === "security" && (
                  <div className="space-y-8">
                    <TwoFactorSettings initialEnabled={twoFactorEnabled} />
                    <LoginHistory />
                    <AdvancedSecurityNote />
                    <div className="border-t border-gray-200 dark:border-gray-700 pt-6 space-y-4">
                      <p className="text-sm text-gray-600 dark:text-gray-400">
                        {t("settings.passwordHelp")}
                      </p>
                      <Link href="/auth/forgot-password">
                        <Button variant="outline">{t("settings.resetPassword")}</Button>
                      </Link>
                    </div>
                  </div>
                )}

                {activeTab === "privacy" && <PrivacyDataControls />}

                {activeTab === "notifications" && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between p-4 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                      <div>
                        <p className="font-medium text-gray-900 dark:text-white">
                          {t("settings.emailNotifications")}
                        </p>
                      </div>
                      <input type="checkbox" defaultChecked className="w-4 h-4" />
                    </div>
                  </div>
                )}

                {activeTab === "ai" && (
                  <div className="space-y-6">
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {t("aiProviders.settingsTabHint")}
                    </p>
                    <Link href="/settings/ai">
                      <Button variant="primary" className="w-full" leftIcon={<Sparkles className="w-4 h-4" />}>
                        {t("aiProviders.openSettings")}
                      </Button>
                    </Link>
                  </div>
                )}

                {activeTab === "billing" && (
                  <div className="space-y-6">
                    <p className="text-sm text-gray-600 dark:text-gray-400">
                      {t("billing.subtitle")}
                    </p>
                    <Link href="/settings/billing">
                      <Button variant="primary" className="w-full" leftIcon={<CreditCard className="w-4 h-4" />}>
                        {t("billing.manageSubscription")}
                      </Button>
                    </Link>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </AuthenticatedLayout>
  );
}

export default function SettingsPage() {
  const { t } = useI18n();
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loading variant="spinner" size="lg" text={t("common.loading")} />
        </div>
      }
    >
      <SettingsPageContent />
    </Suspense>
  );
}
