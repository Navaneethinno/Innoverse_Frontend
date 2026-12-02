import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MessageSquareText, Save } from "lucide-react";
import { Button } from "@/Components/Common/Button";
import { Modal } from "@/Components/Common/Modal";
import { Spinner } from "@/Components/Common/Spinner";
import { useAuth } from "@/Hooks/useAuth";
import { usePagePermission } from "@/Hooks/usePermission";
import { supportMessagesApi } from "@/Services/CaseManagement/supportCases.api";
import { rowsOf } from "@/Services/Epurse/onboarding.api";
import { useInstitutionFilter } from "@/Utils/Lib/institutionFilter";
import { canChooseInstitution } from "@/Utils/Lib/institutionScope";
import { notifications } from "@/Utils/Lib/notifications";
import { cn } from "@/Utils/Lib/utils";

const LANGUAGES = ["en", "pt"];
const MAX = 480;
const keyOf = (scenario, language) => `${scenario}|${language}`;

// Customer Cases › Messages (Admin_44): the SMS a customer gets when staff
// move their support case (more information needed, in progress, resolved,
// closed with thanks). Each scenario has built-in words per language; the
// institution may write its own. An empty box goes back to the built-in words.
export function SupportMessagesButton() {
  const { t } = useTranslation("cases");
  const can = usePagePermission();
  const [open, setOpen] = useState(false);
  if (!can("View")) return null;
  return (
    <>
      <Button variant="secondary" size="sm" icon={MessageSquareText} onClick={() => setOpen(true)}>
        {t("smTitle")}
      </Button>
      {open && <SupportMessages onClose={() => setOpen(false)} />}
    </>
  );
}

function SupportMessages({ onClose }) {
  const { t } = useTranslation(["cases", "common"]);
  const can = usePagePermission();
  const me = useAuth((s) => s.user);
  const chooser = canChooseInstitution();
  const picked = useInstitutionFilter();
  const institution = chooser ? picked || String(me?.inst_profile_id ?? "") : null;
  const scope = useCallback((body = {}) => (chooser && institution ? { ...body, inst_profile_id: Number(institution) } : body), [chooser, institution]);
  const [data, setData] = useState(null);
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);

  const saved = useMemo(() => Object.fromEntries((data?.messages ?? []).map((m) => [keyOf(m.scenario, m.language), m.text ?? ""])), [data]);
  const load = useCallback(async () => {
    try {
      const d = rowsOf(await supportMessagesApi.get(scope()))[0] ?? null;
      setData(d);
      setForm(Object.fromEntries((d?.messages ?? []).map((m) => [keyOf(m.scenario, m.language), m.text ?? ""])));
    } catch (error) {
      notifications.error(error.message);
      onClose();
    }
    // onClose is the parent's inline setter; loading follows the institution.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);
  useEffect(() => {
    void load();
  }, [load]);

  const scenarios = data?.scenarios ?? [];
  const changed = scenarios.flatMap((s) => LANGUAGES.map((l) => keyOf(s, l))).filter((k) => (form[k] ?? "").trim() !== (saved[k] ?? "").trim());
  const tooLong = Object.values(form).some((v) => (v ?? "").length > MAX);
  const editable = can("Edit");
  const blocked = !editable ? t("smNoEdit") : tooLong ? t("smTooLong", { max: MAX }) : !changed.length ? t("smNothingChanged") : null;

  const save = async () => {
    setBusy(true);
    try {
      for (const k of changed) {
        const [scenario, language] = k.split("|");
        await supportMessagesApi.set(scope({ scenario, language, text: (form[k] ?? "").trim() }));
      }
      notifications.success(t("smSaved", { count: changed.length }));
      await load();
    } catch (error) {
      notifications.error(error.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      icon={<MessageSquareText size={15} />}
      title={t("smTitle")}
      subtitle={t("smSubtitle")}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t("common:cancel")}
          </Button>
          <Button icon={Save} loading={busy} disabled={Boolean(blocked) || busy} disabledReason={blocked || undefined} onClick={() => void save()}>
            {t("smSave")}
          </Button>
        </div>
      }
    >
      {!data ? (
        <div className="flex justify-center py-8">
          <Spinner size={20} />
        </div>
      ) : (
        <div className="space-y-4">
          {data.placeholders?.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {t("smPlaceholders")}{" "}
              {data.placeholders.map((p) => (
                <code key={p} className="mr-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground">
                  {p}
                </code>
              ))}
            </p>
          )}
          {scenarios.map((scenario) => (
            <div key={scenario} className="rounded-2xl border border-border p-4">
              <p className="text-sm font-bold">{t(`smScenario_${scenario}`, { defaultValue: scenario })}</p>
              <p className="mb-3 text-xs text-muted-foreground">{t(`smWhen_${scenario}`, { defaultValue: "" })}</p>
              <div className="grid gap-3 md:grid-cols-2">
                {LANGUAGES.map((language) => {
                  const k = keyOf(scenario, language);
                  const value = form[k] ?? "";
                  return (
                    <label key={k} className="text-xs font-semibold text-muted-foreground">
                      {t(`smLang_${language}`)}
                      <textarea
                        value={value}
                        disabled={!editable || busy}
                        maxLength={MAX + 20}
                        placeholder={t("smDefault")}
                        onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))}
                        className={cn("mt-1.5 min-h-24 w-full rounded-xl border border-border bg-card p-3 text-sm font-normal text-foreground outline-none focus:border-primary", value.length > MAX && "border-destructive")}
                      />
                      <span className={cn("mt-1 block text-right text-[10px] font-normal", value.length > MAX ? "text-destructive" : "text-muted-foreground")}>
                        {value.trim() ? `${value.length}/${MAX}` : t("smUsingDefault")}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}
