import { DocumentTreeEditor, DocumentTreeView } from "./DocumentTree";
import { BackButton } from "@/Components/Common/TextButtons";
import { mergeStatusColumns } from "@/Components/MakerChecker/statusColumns";
import { ListTable } from "@/Components/Common/ListView";
import { useServerList } from "@/Hooks/useServerList";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ArrowLeft, CheckCircle2, Pencil, Plus, Power, RotateCcw, Save, Send, Trash2, XCircle } from "lucide-react";
import { Button } from "@/Components/Common/Button";
import { DataTable } from "@/Components/Common/DataTable";
import { ListPanel } from "@/Components/Common/ListPanel";
import { PageTitle } from "@/Components/Common/PageTitle";
import { StatusBadge } from "@/Components/MakerChecker/StatusBadge";
import { getMakerCheckerButtons } from "@/Components/MakerChecker/buttonVisibility";
import { RowActions } from "@/Components/Common/RowActions";
import { PageSkeleton } from "@/Components/Common/PageSkeleton";
import { Modal } from "@/Components/Common/Modal";
import { accountDate } from "@/Components/InnoCBS/Accounts/accountShared";
import { RequiredMark } from "@/Components/Common/RequiredMark";
import { ActionButtons, AuditTimeline, Problems, Section, inputClass, labelClass } from "@/Components/InnoCBS/Deposits/depositShared";
import { ProductStatus } from "@/Components/InnoCBS/Settings/DepositProducts/productShared";
import { Field, MiniTable, Tabs, useInstitutionScope } from "@/Components/InnoCBS/Loans/loanShared";
import { useListSearch } from "@/Hooks/useListSearch";
import { usePagePermission } from "@/Hooks/usePermission";
import { rowsOf } from "@/Services/Epurse/onboarding.api";
import { institutionDocumentsApi as api } from "@/Services/Institution/institutionDocuments.api";
import { notifications } from "@/Utils/Lib/notifications";
import { cn } from "@/Utils/Lib/utils";
import { actorText } from "@/Utils/Lib/actor";
import { ActionIconButton } from "@/Components/Common/ActionIconButton";
import { VerbDialog } from "@/Components/MakerChecker/SetupDocument";
import { SupportContacts } from "./SupportContacts";

// The status tabs, as the list call filters them (Pending is its own call).
const CODE = /^[A-Z0-9_]{1,64}$/;
const blankText = () => ({ channel: "ALL", language: "", title: "", content: "", content_format: "MARKDOWN" });
const pairOf = (x) => `${x.channel}|${x.language ?? ""}`;

// The fields and texts as the server takes them.
const toBody = (c) => ({
  name: String(c.name ?? "").trim(),
  description: String(c.description ?? "").trim(),
  audience: c.audience,
  // DOCUMENT (default) or TUTORIAL (one app tutorial screen); a tutorial
  // can't require acceptance. sort_order 0-9999 orders the tutorial screens.
  purpose: c.purpose || "DOCUMENT",
  sort_order: Number(c.sort_order) || 0,
  requires_acceptance: c.purpose === "TUTORIAL" ? false : Boolean(c.requires_acceptance),
  texts: (c.texts ?? []).map((x) => ({ channel: x.channel, language: x.language ?? "", title: String(x.title ?? "").trim(), content: x.content ?? "", content_format: x.content_format || "MARKDOWN" })),
});

function useDocumentOptions(instProfileId) {
  const [options, setOptions] = useState(null);
  useEffect(() => {
    api
      .options(instProfileId ? { inst_profile_id: instProfileId } : {})
      .then((r) => setOptions(rowsOf(r)[0] ?? {}))
      .catch((e) => {
        notifications.error(e.message);
        setOptions({});
      });
  }, [instProfileId]);
  return options;
}

const nameIn = (list, code) => (list ?? []).find((x) => x.code === (code ?? ""))?.name ?? (code || "—");

// INSTITUTION > Institution Documents (menu 217): terms, privacy and other
// texts for customers and merchants, each text per channel and language.
export function InstitutionDocuments() {
  const { t } = useTranslation(["documents", "common"]);
  const can = usePagePermission();
  const { chooser, institution, scope } = useInstitutionScope();
  const [screen, setScreen] = useState(null);
  // Documents, or the institution's support contacts (same menu, same rights).
  const [tab, setTab] = useState("documents");
  const list = useServerList({ api: api.listPath, call: api.list });
  const load = list.reload;

  const back = () => {
    setScreen(null);
    load();
  };
  if (screen?.kind === "edit") return <DocumentEditor doc={screen.doc} scope={scope} onClose={() => (screen.doc ? setScreen({ kind: "view", id: screen.doc.id }) : back())} onSaved={(id) => setScreen({ kind: "view", id })} />;
  if (screen?.kind === "view") return <DocumentView id={screen.id} initialTab={screen.tab} onBack={back} onEdit={(doc) => setScreen({ kind: "edit", doc })} />;

  // A row's Edit needs the whole document (its texts), so it is read first.
  const openEditor = async (id) => {
    try {
      setScreen({ kind: "edit", doc: rowsOf(await api.get({ id }))[0] });
    } catch (error) {
      notifications.error(error.message);
    }
  };

  const columns = mergeStatusColumns([
    {
      key: "name",
      label: t("document"),
      render: (d) => (
        <div>
          <p className="font-semibold text-foreground">{d.name || d.code}</p>
          <p className="text-[11px] text-muted-foreground">{d.code}</p>
        </div>
      ),
    },
    { key: "audience", label: t("audience"), render: (d) => <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold">{t(`audience_${d.audience}`, { defaultValue: d.audience })}</span> },
    { key: "text_count", label: t("texts"), render: (d) => <span className="tabular-nums">{d.text_count ?? "—"}</span> },
    { key: "purpose", label: t("campaigns:purpose"), render: (d) => <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-bold">{t(`campaigns:purpose_${d.purpose ?? "DOCUMENT"}`)}{d.purpose === "TUTORIAL" && d.sort_order != null ? ` · ${d.sort_order}` : ""}</span> },
    { key: "requires_acceptance", label: t("acceptance"), render: (d) => (d.requires_acceptance ? t("mustAccept") : t("infoOnly")) },
    { key: "inst_profile_name", label: t("institution"), render: (d) => d.inst_profile_name ?? "—" },
    { key: "status", label: t("status"), sortValue: (d) => d.status_name ?? "", render: (d) => (d.status_name ? <StatusBadge status={String(d.status_name)} /> : "—") },
    {
      key: "actions",
      label: t("common:actions"),
      sortable: false,
      render: (d) => {
        const b = getMakerCheckerButtons(d, { canEdit: can("Edit") });
        return <RowActions buttons={{ view: b.view, edit: b.edit, audit: b.audit }} onView={() => setScreen({ kind: "view", id: d.id })} onEdit={() => void openEditor(d.id)} onAudit={() => setScreen({ kind: "view", id: d.id, tab: "history" })} />;
      },
    },
  ]);

  const tabs = <Tabs tabs={[{ key: "documents" }, { key: "contacts" }]} value={tab} onChange={setTab} labelOf={(k) => t(k === "contacts" ? "sc_tab" : "title")} />;
  if (tab === "contacts") {
    return (
      <div className="space-y-4 pb-6">
        <div>
          <PageTitle>{t("title")}</PageTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {tabs}
        <SupportContacts />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-6">
      <div>
        <PageTitle>{t("title")}</PageTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>
      {tabs}
      <ListTable
        list={list}
        actions={
          can("Add") && (
            <Button disabled={chooser && !institution} disabledReason={t("common:blockedNeedsInstitution")} onClick={() => setScreen({ kind: "edit", doc: null })} size="xs" className="flex">
              <Plus size={14} /> {t("newDocument")}
            </Button>
          )
        }
        columns={columns}
        rowKey={(d) => d.id}
        title={t("title")}
        emptyTitle={t("noDocuments")}
        emptyDescription={t("noDocumentsHint")}
      />
    </div>
  );
}

// A text's content as written (Markdown and HTML shown as source, never run).
// Document codes with writing guidelines (Admin_44): where each is shown and
// how to write it.
const GUIDE_CODES = ["FIN_EDUCATION", "FAQ", "SAVINGS_TERMS", "TERMS"];

function TextContent({ text }) {
  if (text.content_format === "TREE") return <DocumentTreeView content={text.content} />;
  return <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-muted/30 p-3 font-sans text-sm">{text.content}</pre>;
}

// The texts of a configuration; with `other`, texts new or changed are marked.
function TextsTable({ texts, options, other, onOpen }) {
  const { t } = useTranslation("documents");
  const before = other ? new Map(other.map((x) => [pairOf(x), JSON.stringify(x)])) : null;
  return (
    <MiniTable
      rows={texts ?? []}
      rowKey={pairOf}
      empty={t("noTexts")}
      rowClass={(x) => (before && before.get(pairOf(x)) !== JSON.stringify(x) ? "bg-amber-50" : undefined)}
      columns={[
        { key: "channel", label: t("channel"), render: (x) => nameIn(options?.channels, x.channel) },
        { key: "language", label: t("language"), render: (x) => nameIn(options?.languages, x.language) },
        { key: "title", label: t("textTitle"), render: (x) => <b>{x.title}</b> },
        { key: "content_format", label: t("format"), render: (x) => t(`format_${x.content_format}`, { defaultValue: x.content_format }) },
        { key: "size", label: t("length"), render: (x) => <span className="tabular-nums">{t("chars", { count: (x.content ?? "").length })}</span> },
        { key: "open", label: "", render: (x) => <RowActions buttons={{ view: true }} onView={() => onOpen(x)} /> },
      ]}
    />
  );
}

// One document: what is in effect, what waits for a checker, and its
// versions, acceptances and history.
function DocumentView({ id, initialTab = "texts", onBack, onEdit }) {
  const { t } = useTranslation(["documents", "deposits"]);
  const can = usePagePermission();
  const [d, setD] = useState(null);
  const [audit, setAudit] = useState([]);
  const [tab, setTab] = useState(initialTab);
  const [dialog, setDialog] = useState(null);
  const [reading, setReading] = useState(null);
  const [busy, setBusy] = useState(false);
  const options = useDocumentOptions(d?.inst_profile_id);

  const reload = useCallback(async () => {
    try {
      const [got, history] = await Promise.all([api.get({ id }), api.audit({ id }).catch(() => null)]);
      setD(rowsOf(got)[0] ?? null);
      setAudit(history ? rowsOf(history) : []);
    } catch (error) {
      notifications.error(error.message);
    }
  }, [id]);
  useEffect(() => {
    void reload();
  }, [reload]);

  const act = async (verb, narration) => {
    setBusy(true);
    try {
      const response = await api[verb]({ id, ...(narration ? { narration } : {}) });
      if (response?.message) notifications.success(response.message);
      setDialog(null);
      if (verb === "delete" && Number(d.status) === 9) return onBack();
      await reload();
    } catch (error) {
      notifications.error(error.message);
    } finally {
      setBusy(false);
    }
  };

  if (!d) return <PageSkeleton />;

  const a = d.actions ?? {};
  const ask = (verb) => () => setDialog(verb);
  const buttons = [
    a.edit && can("Edit") && { key: "edit", label: t("edit"), icon: Pencil, run: () => onEdit(d) },
    a.submit && can("Add") && { key: "submit", label: t("submit"), icon: Send, variant: "outline", run: ask("submit") },
    a.deactivate && can("Change Status") && { key: "deactivate", label: t("deactivate"), icon: Power, run: ask("deactivate") },
    a.reactivate && can("Change Status") && { key: "reactivate", label: t("reactivate"), icon: RotateCcw, run: ask("reactivate") },
    a.delete && can("Delete") && { key: "delete", label: t("delete"), icon: Trash2, variant: "danger", run: ask("delete") },
    a.deauth && can("Authorise") && { key: "deauth", label: t("reject"), icon: XCircle, variant: "danger", run: ask("deauth") },
    a.auth && can("Authorise") && { key: "auth", label: t("approve"), icon: CheckCircle2, variant: "primary", run: ask("auth") },
  ];
  const shown = d.draft ?? d.config;
  const version = (x) => d.published?.find((p) => pairOf(p) === pairOf(x));

  return (
    <div className="pb-8 pt-4">
      <BackButton onClick={onBack}>
        <ArrowLeft size={15} /> {t("backToDocuments")}
      </BackButton>
      <div className="mb-4 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-black">{d.name || d.code}</h1>
              <ProductStatus product={d} />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {d.code} · {t(`audience_${shown?.audience ?? d.audience}`, { defaultValue: shown?.audience ?? d.audience })} · {(shown?.requires_acceptance ?? d.requires_acceptance) ? t("mustAccept") : t("infoOnly")} · {d.inst_profile_name}
            </p>
            {shown?.description && <p className="mt-2 text-sm">{shown.description}</p>}
          </div>
          <ActionButtons buttons={buttons} busy={busy} />
        </div>
        {d.warnings?.length > 0 && (
          <ul className="mt-3 grid gap-1 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            {d.warnings.map((w) => (
              <li key={w} className="flex items-start gap-1.5">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" /> {w}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Tabs tabs={["texts", "versions", "acceptances", "history"].map((key) => ({ key }))} value={tab} onChange={setTab} labelOf={(key) => t(`tab_${key}`)} />

      {tab === "texts" &&
        (d.pending ? (
          <div className="grid gap-4">
            {d.config && (
              <Section title={t("inEffect")}>
                <TextsTable texts={d.config.texts} options={options} onOpen={setReading} />
              </Section>
            )}
            <Section title={t("deposits:proposedBy", { action: t(`deposits:pending_${d.pending.action}`, { defaultValue: d.pending.action }), name: actorText(d.pending, "proposed_by", "—"), date: accountDate(d.pending.proposed_at) })} className="border-amber-300 ring-1 ring-amber-200">
              {d.pending.config ? <TextsTable texts={d.pending.config.texts} options={options} other={d.config?.texts} onOpen={setReading} /> : <p className="text-sm text-muted-foreground">{t(`pendingHint_${d.pending.action}`, { defaultValue: "" })}</p>}
            </Section>
          </div>
        ) : (
          <Section title={d.draft ? t("draft") : t("inEffect")}>
            <TextsTable texts={shown?.texts} options={options} onOpen={(x) => setReading({ ...x, version: version(x) })} />
          </Section>
        ))}
      {tab === "versions" && <VersionsTab id={id} options={options} />}
      {tab === "acceptances" && <AcceptancesTab id={id} options={options} />}
      {tab === "history" && (
        <Section title={t("tab_history")}>
          <AuditTimeline audit={audit} />
        </Section>
      )}

      {reading && (
        <Modal open onClose={() => setReading(null)} size="lg" title={reading.title} subtitle={`${nameIn(options?.channels, reading.channel)} · ${nameIn(options?.languages, reading.language)} · ${t(`format_${reading.content_format}`, { defaultValue: reading.content_format })}${reading.version ? ` · ${t("versionX", { n: reading.version.version_no })}` : ""}`}>
          <TextContent text={reading} />
        </Modal>
      )}
      <VerbDialog dialog={dialog} t={t} busy={busy} onClose={() => setDialog(null)} onSave={(narration) => act(dialog, narration)} />
    </div>
  );
}

const VERSION_TONE = { CURRENT: "bg-emerald-50 text-emerald-800", SUPERSEDED: "bg-muted text-muted-foreground", WITHDRAWN: "bg-red-50 text-red-700" };
const VersionStatus = ({ status }) => {
  const { t } = useTranslation("documents");
  return <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", VERSION_TONE[status] ?? "bg-muted")}>{t(`vstatus_${status}`, { defaultValue: status })}</span>;
};

// Every version of every text; an old text opens with its content.
function VersionsTab({ id, options }) {
  const { t } = useTranslation("documents");
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(null);
  useEffect(() => {
    api
      .versions({ id })
      .then((r) => setRows(rowsOf(r)))
      .catch((e) => {
        notifications.error(e.message);
        setRows([]);
      });
  }, [id]);
  const read = async (versionId) => {
    try {
      setOpen(rowsOf(await api.version_get({ version_id: versionId }))[0] ?? null);
    } catch (e) {
      notifications.error(e.message);
    }
  };
  if (!rows) return <PageSkeleton />;
  return (
    <Section title={t("tab_versions")}>
      <MiniTable
        rows={rows}
        rowKey={(v) => v.version_id}
        empty={t("noVersions")}
        columns={[
          { key: "pair", label: t("text"), render: (v) => `${nameIn(options?.channels, v.channel)} · ${nameIn(options?.languages, v.language)}` },
          { key: "version_no", label: t("version"), render: (v) => <b className="tabular-nums">v{v.version_no}</b> },
          { key: "title", label: t("textTitle"), render: (v) => v.title },
          { key: "status", label: t("status"), render: (v) => <VersionStatus status={v.status} /> },
          { key: "published_at", label: t("published"), render: (v) => `${accountDate(v.published_at)} · ${v.published_by ?? "—"}` },
          { key: "ended_at", label: t("ended"), render: (v) => (v.ended_at ? accountDate(v.ended_at) : "—") },
          { key: "open", label: "", render: (v) => <RowActions buttons={{ view: true }} onView={() => void read(v.version_id)} /> },
        ]}
      />
      {open && (
        <Modal open onClose={() => setOpen(null)} size="lg" title={open.title} subtitle={`${nameIn(options?.channels, open.channel)} · ${nameIn(options?.languages, open.language)} · ${t("versionX", { n: open.version_no })} · ${t(`vstatus_${open.status}`, { defaultValue: open.status })}`}>
          <TextContent text={open} />
        </Modal>
      )}
    </Section>
  );
}

// Who accepted which version, with the count per version.
function AcceptancesTab({ id, options }) {
  const { t } = useTranslation("documents");
  const [versionId, setVersionId] = useState("");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const { term, bind } = useListSearch(() => setPage(1));
  const [data, setData] = useState({ items: [], total: 0, by_version: [] });
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setLoading(true);
    api
      .acceptances({ id, page, page_size: limit, ...(versionId ? { version_id: Number(versionId) } : {}), ...(term ? { search: term } : {}) })
      .then((r) => {
        const row = rowsOf(r)[0] ?? {};
        setData((prev) => ({ items: row.items ?? [], total: row.total ?? 0, by_version: row.by_version ?? prev.by_version }));
      })
      .catch((e) => notifications.error(e.message))
      .finally(() => setLoading(false));
  }, [id, page, limit, versionId, term]);
  const pairName = (v) => `${nameIn(options?.channels, v.channel)} · ${nameIn(options?.languages, v.language)} · v${v.version_no}`;
  return (
    <div className="grid gap-4">
      {data.by_version.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {data.by_version.map((v) => (
            <button
              key={v.version_id}
              type="button"
              onClick={() => {
                setVersionId(String(v.version_id) === versionId ? "" : String(v.version_id));
                setPage(1);
              }}
              className={cn("rounded-2xl border bg-card p-3 text-left transition-colors hover:border-primary", String(v.version_id) === versionId ? "border-primary ring-1 ring-primary" : "border-border")}
            >
              <p className="text-[11px] font-semibold text-muted-foreground">{pairName(v)}</p>
              <p className="mt-1 flex items-center justify-between gap-2">
                <span className="text-2xl font-black tabular-nums">{v.accepted}</span>
                <VersionStatus status={v.status} />
              </p>
            </button>
          ))}
        </div>
      )}
      <ListPanel tabs={[]} rows={data.items} total={data.total} serverFiltered {...bind} searchPlaceholder={t("searchAcceptances")}>
        <DataTable
          bare
          rows={data.items}
          rowKey={(r, i) => `${r.version_id}-${r.login_id}-${i}`}
          isLoading={loading}
          title={t("tab_acceptances")}
          emptyTitle={t("noAcceptances")}
          emptyDescription={t("noAcceptancesHint")}
          serverSorted
          columns={[
            { key: "name", label: t("acceptedBy"), align: "left", render: (r) => <span className="text-xs"><b>{r.name}</b> <span className="text-muted-foreground">{r.login_id}</span></span> },
            { key: "party", label: t("party"), render: (r) => <span className="text-xs">{t(`audience_${r.party}`, { defaultValue: r.party })}</span> },
            { key: "version", label: t("text"), render: (r) => <span className="text-xs">{pairName(r)}</span> },
            { key: "accepted_on", label: t("acceptedOn"), render: (r) => <span className="text-xs">{r.accepted_on}</span> },
            { key: "accepted_at", label: t("when"), render: (r) => <span className="whitespace-nowrap text-xs">{accountDate(r.accepted_at)}</span> },
          ]}
          serverPagination={{
            page,
            totalPages: Math.max(1, Math.ceil(data.total / limit)),
            totalRecords: data.total,
            onPageChange: setPage,
            limit,
            onLimitChange: (n) => {
              setLimit(Math.min(n, 100));
              setPage(1);
            },
          }}
        />
      </ListPanel>
    </div>
  );
}

// Add or edit a document. A new one or a Draft / Rejected Add saves drafts
// and is submitted; a live one proposes its change in one edit.
function DocumentEditor({ doc, scope, onClose, onSaved }) {
  const { t } = useTranslation(["documents", "deposits"]);
  const options = useDocumentOptions(doc?.inst_profile_id ?? scope().inst_profile_id);
  const [code, setCode] = useState("");
  const [config, setConfig] = useState(null);
  const [id, setId] = useState(doc?.id ?? null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const drafting = !doc || [9, 5].includes(Number(doc.status));
  const started = useRef(false);

  useEffect(() => {
    if (!options || started.current) return;
    started.current = true;
    const source = doc ? (doc.draft ?? doc.pending?.config ?? doc.config) : options.defaults;
    setConfig(structuredClone(source ?? { audience: "ALL", purpose: "DOCUMENT", sort_order: "", requires_acceptance: false, texts: [] }));
  }, [options, doc]);

  if (!config || !options) return <PageSkeleton />;

  const max = options.max_content_length ?? 200000;
  const texts = config.texts ?? [];
  const pairs = texts.map(pairOf);
  const duplicate = pairs.some((p, i) => pairs.indexOf(p) !== i);
  const textsOk = texts.every((x) => x.channel && String(x.title ?? "").trim() && String(x.content ?? "").trim() && x.title.length <= 255 && x.content.length <= max) && !duplicate;
  const codeOk = doc || CODE.test(code);
  // A draft needs only the code; a submit needs a name and at least one text.
  const draftReady = codeOk && !duplicate;
  const submitReady = codeOk && String(config.name ?? "").trim() && texts.length > 0 && textsOk;
  const setText = (i, patch) => setConfig((c) => ({ ...c, texts: c.texts.map((x, k) => (k === i ? { ...x, ...patch } : x)) }));
  const listOf = (rows) => ({ type: "select", options: (rows ?? []).map((x) => ({ value: x.code, label: x.name })) });

  const save = async (submit) => {
    setBusy(true);
    setError("");
    try {
      let savedId = id;
      if (drafting) {
        const body = { ...toBody(config), is_draft: true };
        const response = id ? await api.edit({ id, ...body }) : await api.add(scope({ code, ...body }));
        savedId = rowsOf(response)[0]?.id ?? id;
        setId(savedId);
        if (!submit) {
          notifications.success(t("deposits:draftSaved"));
          return;
        }
      }
      const response = drafting ? await api.submit({ id: savedId }) : await api.edit({ id: savedId, ...toBody(config) });
      notifications.success(response?.message ?? t("deposits:submitted"));
      onSaved(savedId);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-8 pt-4">
      <BackButton onClick={onClose}>
        <ArrowLeft size={15} /> {t("backToDocuments")}
      </BackButton>
      <h1 className="mb-1 text-2xl font-black tracking-tight text-slate-800">{doc ? t("editX", { name: doc.name || doc.code }) : t("newDocument")}</h1>
      <p className="mb-4 text-sm text-muted-foreground">{drafting ? t("draftHint") : t("proposeHint")}</p>

      <Section title={t("document")} className="mb-4">
        {!doc && Object.keys(options.suggested_codes ?? {}).length > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground">{t("suggested")}</span>
            {Object.entries(options.suggested_codes).map(([c, name]) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setCode(c);
                  setConfig((x) => ({ ...x, name: x.name || name }));
                }}
                className={cn("rounded-full border px-2.5 py-1 text-[11px] font-bold transition-colors", code === c ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground hover:border-primary hover:text-primary")}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        {GUIDE_CODES.includes(doc?.code ?? code) && (
          <div className="mb-3 rounded-xl border border-border bg-muted/40 p-3 text-xs leading-5 text-muted-foreground">
            <p className="font-semibold text-foreground">{t(`guide_${doc?.code ?? code}_for`)}</p>
            <p className="mt-1">{t(`guide_${doc?.code ?? code}_how`)}</p>
            <p className="mt-1">{t("guideUssd")}</p>
          </div>
        )}
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <label className={labelClass}>
            {t("code")}
            <RequiredMark />
            <Field field={{ placeholder: "TERMS" }} disabled={Boolean(doc)} value={doc?.code ?? code} onChange={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9_]/g, "").slice(0, 64))} />
            {!doc && <span className="mt-1 block text-[10px] font-normal text-muted-foreground">{t("codeHint")}</span>}
          </label>
          <label className={labelClass}>
            {t("name")}
            <RequiredMark />
            <Field field={{ placeholder: "Terms and Conditions" }} value={config.name} onChange={(v) => setConfig((c) => ({ ...c, name: v }))} />
          </label>
          <label className={labelClass}>
            {t("audience")}
            <Field field={{ type: "select", options: (options.audiences ?? ["ALL", "CUSTOMER", "MERCHANT"]).map((a) => ({ value: a, label: t(`audience_${a}`, { defaultValue: a }) })) }} value={config.audience} onChange={(v) => setConfig((c) => ({ ...c, audience: v }))} />
          </label>
          <label className={cn(labelClass, "md:col-span-2 lg:col-span-2")}>
            {t("description")}
            <Field field={{ placeholder: "What the customer agrees to" }} value={config.description} onChange={(v) => setConfig((c) => ({ ...c, description: v }))} />
          </label>
          <label className={labelClass}>
            {t("campaigns:purpose")}
            <Field field={{ type: "select", options: ["DOCUMENT", "TUTORIAL"].map((p) => ({ value: p, label: t(`campaigns:purpose_${p}`) })) }} value={config.purpose || "DOCUMENT"} onChange={(v) => setConfig((c) => ({ ...c, purpose: v, ...(v === "TUTORIAL" ? { requires_acceptance: false } : {}) }))} />
          </label>
          {config.purpose === "TUTORIAL" && (
            <label className={labelClass}>
              {t("campaigns:sortOrder")}
              <Field field={{ type: "int", placeholder: "0" }} value={config.sort_order ?? ""} onChange={(v) => setConfig((c) => ({ ...c, sort_order: v === "" ? "" : String(Math.min(9999, Number(v))) }))} />
              <span className="mt-1 block text-[10px] font-normal text-muted-foreground">{t("campaigns:sortOrderHint")}</span>
            </label>
          )}
          <div className={cn(labelClass, "self-end")}>
            <Field field={{ type: "bool", label: t("mustAcceptLabel") }} disabled={config.purpose === "TUTORIAL"} value={config.purpose === "TUTORIAL" ? false : config.requires_acceptance} onChange={(v) => setConfig((c) => ({ ...c, requires_acceptance: v }))} />
            {config.purpose === "TUTORIAL" && <span className="mt-1 block text-[10px] font-normal text-muted-foreground">{t("campaigns:tutorialNoAcceptance")}</span>}
          </div>
        </div>
      </Section>

      <Section
        title={
          <>
            {t("texts")}
            <RequiredMark /> <span className="text-[11px] font-normal text-muted-foreground">{t("common:atLeastOne")}</span>
          </>
        }
        action={
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => setConfig((c) => ({ ...c, texts: [...(c.texts ?? []), blankText()] }))}>
            {t("addText")}
          </Button>
        }
      >
        <p className="mb-3 text-xs text-muted-foreground">{t("textsHint")}</p>
        {texts.length === 0 && <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">{t("noTexts")}</p>}
        <div className="grid gap-3">
          {texts.map((x, i) => {
            const clash = pairs.indexOf(pairOf(x)) !== i;
            return (
              <div key={i} className={cn("rounded-2xl border p-3", clash ? "border-red-300 bg-red-50/40" : "border-border")}>
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-[1fr_1fr_2fr_1fr_auto]">
                  <label className={labelClass}>
                    {t("channel")}
                    <Field field={listOf(options.channels)} value={x.channel} onChange={(v) => setText(i, { channel: v })} />
                  </label>
                  <label className={labelClass}>
                    {t("language")}
                    <Field field={listOf(options.languages)} value={x.language ?? ""} onChange={(v) => setText(i, { language: v })} />
                  </label>
                  <label className={labelClass}>
                    {t("textTitle")}
                    <Field field={{ placeholder: "Terms and Conditions" }} value={x.title} onChange={(v) => setText(i, { title: v.slice(0, 255) })} />
                  </label>
                  <label className={labelClass}>
                    {t("format")}
                    <Field field={{ type: "select", options: (options.content_formats ?? ["MARKDOWN", "PLAIN", "HTML"]).map((f) => ({ value: f, label: t(`format_${f}`, { defaultValue: f }) })) }} value={x.content_format} onChange={(v) => setText(i, { content_format: v })} />
                  </label>
                  <ActionIconButton label={t("removeText")} intent="delete" icon={Trash2} onClick={() => setConfig((c) => ({ ...c, texts: c.texts.filter((_, k) => k !== i) }))} className="self-end" />
                </div>
                {x.content_format === "TREE" ? (
                  <div className={cn(labelClass, "mt-3 block")}>
                    {t("treeContent")}
                    <DocumentTreeEditor content={x.content} limits={options.tree_limits} onChange={(v) => setText(i, { content: v })} />
                  </div>
                ) : (
                <label className={cn(labelClass, "mt-3 block")}>
                  {t("content")}
                  <textarea
                    className={cn(inputClass, "mt-1 min-h-40 resize-y font-mono text-xs leading-relaxed")}
                    value={x.content}
                    maxLength={max}
                    placeholder={x.content_format === "MARKDOWN" ? "# Terms\n\n1. Use the wallet lawfully.\n2. Keep your PIN secret." : x.content_format === "HTML" ? "<h1>Terms</h1>\n<p>Use the wallet lawfully.</p>" : "Use the wallet lawfully. Keep your PIN secret."}
                    onChange={(e) => setText(i, { content: e.target.value })}
                  />
                </label>
                )}
                <div className="mt-1 flex justify-between gap-2 text-[10px] text-muted-foreground">
                  <span className="font-semibold text-red-700">{clash ? t("duplicatePair") : ""}</span>
                  {x.content_format !== "TREE" && <span className="tabular-nums">{t("charsOf", { count: (x.content ?? "").length, max: max.toLocaleString() })}</span>}
                </div>
              </div>
            );
          })}
        </div>
      </Section>

      {error && (
        <div className="mt-4">
          <Problems message={error} />
        </div>
      )}
      <div className="sticky bottom-0 mt-4 flex flex-wrap justify-end gap-2 border-t border-border bg-[var(--background)] py-3">
        <Button variant="ghost" onClick={onClose}>
          {t("cancel")}
        </Button>
        {drafting && (
          <Button variant="secondary" icon={Save} loading={busy} disabled={!draftReady} disabledReason={t("common:blockedFillRequired")} onClick={() => save(false)}>
            {t("deposits:saveDraft")}
          </Button>
        )}
        <Button icon={Send} loading={busy} disabled={!submitReady} disabledReason={t("common:blockedFillRequired")} onClick={() => save(true)}>
          {drafting ? t("deposits:submitForApproval") : t("proposeChanges")}
        </Button>
      </div>
    </div>
  );
}
