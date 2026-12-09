'use client';

import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { Brain } from 'lucide-react';
import { AuthenticatedLayout } from '@/components/layout/authenticated-layout';
import { Loading } from '@/components/ui/loading';
import { TaxIntelligencePanel } from '@/components/tax-intelligence/tax-intelligence-panel';

export default function TaxIntelligencePage() {
  const { status } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.push('/auth/login');
    }
  }, [status, router]);

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loading variant="spinner" size="lg" text="Lädt…" />
      </div>
    );
  }

  if (status === 'unauthenticated') return null;

  return (
    <AuthenticatedLayout>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="container mx-auto px-4 py-8">
          <div className="mb-6">
            <h1 className="flex items-center gap-2 text-3xl font-bold text-gray-900 dark:text-white">
              <Brain className="h-8 w-8 text-blue-600 dark:text-blue-400" />
              Meine Tax Intelligence
            </h1>
            <p className="mt-2 text-gray-600 dark:text-gray-400">
              Optionaler Hilfsmittel-Bereich: Profil/Fakten, regelbasierter
              Optimierer, Lernzentrum und Szenario-Simulator — nur mit
              Einwilligung. Document Intelligence bleibt der Kern.
            </p>
          </div>
          <TaxIntelligencePanel />
        </div>
      </div>
    </AuthenticatedLayout>
  );
}
