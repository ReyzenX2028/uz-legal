import { Library } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import type { LawSummary } from "../api/types";
import { ErrorState } from "../components/ErrorState";
import { LawCard } from "../components/LawCard";
import { LegalTextNotice } from "../components/LegalTextNotice";
import { PageHeader } from "../components/PageHeader";
import { Reveal } from "../components/Reveal";
import { SkeletonCard } from "../components/Skeleton";
import { useLanguage } from "../context/LanguageContext";

export function LawsPage() {
  const { t } = useLanguage();
  const [laws, setLaws] = useState<LawSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLaws(await api.laws());
    } catch (err) {
      setError(err instanceof ApiError && err.code === "network" ? t("api.network") : err instanceof Error ? err.message : t("api.generic"));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <PageHeader
        kicker={t("laws.kicker")}
        title={t("laws.title")}
        subtitle={t("laws.subtitle")}
        icon={<Library size={17} />}
      />
      <LegalTextNotice className="mb-6" />

      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : loading && !laws ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <SkeletonCard lines={5} />
          <SkeletonCard lines={5} />
        </div>
      ) : laws ? (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {laws.map((law, index) => (
            <Reveal key={law.id} delay={index * 0.06}>
              <LawCard law={law} detailed index={index} />
            </Reveal>
          ))}
        </div>
      ) : null}
    </div>
  );
}
