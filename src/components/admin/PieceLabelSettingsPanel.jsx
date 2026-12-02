import React, { useEffect, useState } from 'react';
import { Flame, Loader2, PackageCheck, Plus, Printer, Tag, X } from 'lucide-react';
import { normalizePrinters, newPrinter, PRINTER_KIND_LABEL } from '@/lib/tagPrinting';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/components/ui/use-toast';
import {
  LABEL_SIZE_PRESETS, LABEL_FIELDS, MIN_LABEL_IN, MAX_LABEL_IN, normalizePieceLabelSettings,
} from '@/lib/pieceLabelSettings';

// Admin → Piece Labels: the label stock this company prints piece stickers
// on (Project → Pieces → Print labels) and which fields go on them. Saved to
// Company.piece_label_settings; pieceLabelPdf.js fits the layout to the size.
export default function PieceLabelSettingsPanel() {
  const { toast } = useToast();
  const [company, setCompany] = useState(null);
  const [form, setForm] = useState(() => normalizePieceLabelSettings(null));
  const [printers, setPrinters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getEffectiveCompany()
      .then((c) => {
        setCompany(c);
        setForm(normalizePieceLabelSettings(c?.piece_label_settings));
        setPrinters(normalizePrinters(c?.label_printers));
      })
      .catch(() => setCompany(null))
      .finally(() => setLoading(false));
  }, []);

  const pickSize = (key) => {
    const preset = LABEL_SIZE_PRESETS.find((p) => p.key === key);
    setForm((f) => (preset
      ? { ...f, size_key: key, width_in: preset.widthIn, height_in: preset.heightIn }
      : { ...f, size_key: 'custom' }));
  };

  const toggleField = (key) => {
    setForm((f) => ({ ...f, fields: f.fields.includes(key) ? f.fields.filter((k) => k !== key) : [...f.fields, key] }));
  };

  const handleSave = async () => {
    if (!company?.id) {
      toast({ title: 'No active company to save settings for', variant: 'destructive' });
      return;
    }
    const settings = normalizePieceLabelSettings(form);
    setSaving(true);
    try {
      const cleanPrinters = normalizePrinters(printers);
      const updated = await db.entities.Company.update(company.id, { piece_label_settings: settings, label_printers: cleanPrinters });
      setCompany(updated);
      setForm(settings);
      setPrinters(cleanPrinters);
      toast({ title: 'Label settings saved', description: `Sticker ${settings.width_in}" x ${settings.height_in}", kit tag ${settings.kit_tag.width_in}" x ${settings.kit_tag.height_in}", kettle tag ${settings.galv_tag.width_in}" x ${settings.galv_tag.height_in}" — ${cleanPrinters.length} printer${cleanPrinters.length === 1 ? '' : 's'}.` });
    } catch (e) {
      toast({ title: 'Unable to save label settings', description: e?.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-48"><Loader2 className="w-6 h-6 text-primary animate-spin" /></div>;
  }

  const isCustom = form.size_key === 'custom';

  return (
    <div className="steel-card p-5 space-y-6 max-w-2xl">
      <div>
        <h3 className="font-semibold flex items-center gap-2"><Tag className="w-4 h-4 text-primary" />Piece Labels</h3>
        <p className="text-xs text-muted-foreground mt-1">
          The sticker size your label printer uses and what prints on each piece label. Used by Project → Pieces → Print labels:
          one label per page, cut to this size.
        </p>
      </div>

      <div className="space-y-2">
        <Label>Label size</Label>
        <div className="flex flex-wrap gap-2">
          {LABEL_SIZE_PRESETS.map((p) => (
            <Button key={p.key} type="button" size="sm" variant={form.size_key === p.key ? 'default' : 'outline'} onClick={() => pickSize(p.key)}>
              {p.label}
            </Button>
          ))}
          <Button type="button" size="sm" variant={isCustom ? 'default' : 'outline'} onClick={() => pickSize('custom')}>Custom</Button>
        </div>
        {isCustom && (
          <div className="flex items-end gap-3 pt-2">
            <div>
              <Label className="text-xs">Width (in)</Label>
              <Input type="number" step="0.25" min={MIN_LABEL_IN} max={MAX_LABEL_IN} value={form.width_in}
                onChange={(e) => setForm((f) => ({ ...f, width_in: e.target.value }))} className="h-8 w-24 mt-1" />
            </div>
            <span className="pb-2 text-muted-foreground">x</span>
            <div>
              <Label className="text-xs">Height (in)</Label>
              <Input type="number" step="0.25" min={MIN_LABEL_IN} max={MAX_LABEL_IN} value={form.height_in}
                onChange={(e) => setForm((f) => ({ ...f, height_in: e.target.value }))} className="h-8 w-24 mt-1" />
            </div>
            <span className="pb-2 text-xs text-muted-foreground">{MIN_LABEL_IN}" to {MAX_LABEL_IN}" each side</span>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label>Print on each label</Label>
        <p className="text-xs text-muted-foreground">The QR code always prints. Turned-off boxes leave more room for the rest.</p>
        <div className="grid sm:grid-cols-2 gap-2">
          {LABEL_FIELDS.map((f) => (
            <label key={f.key} className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={form.fields.includes(f.key)} onCheckedChange={() => toggleField(f.key)} />
              {f.label}
            </label>
          ))}
        </div>
        <label className="flex items-center gap-2 text-sm cursor-pointer pt-1">
          <Checkbox checked={form.uppercase} onCheckedChange={(v) => setForm((f) => ({ ...f, uppercase: v === true }))} />
          Print in capital letters
        </label>
      </div>

      <div className="space-y-2 border-t border-border pt-5" data-kit-tag-settings>
        <h4 className="font-semibold flex items-center gap-2"><PackageCheck className="w-4 h-4 text-primary" />Kit List tag</h4>
        <p className="text-xs text-muted-foreground">
          The second label style: one tag per assembly listing its main member and every part pulled for it, with its own
          kit QR code (scanning it marks the assembly kitted). Printed from Project → Pieces → Print labels → Kit List tags.
        </p>
        <Label>Kit tag size</Label>
        <div className="flex flex-wrap gap-2">
          {LABEL_SIZE_PRESETS.map((p) => (
            <Button key={p.key} type="button" size="sm" variant={form.kit_tag.size_key === p.key ? 'default' : 'outline'}
              onClick={() => setForm((f) => ({ ...f, kit_tag: { size_key: p.key, width_in: p.widthIn, height_in: p.heightIn } }))}>
              {p.label}
            </Button>
          ))}
          <Button type="button" size="sm" variant={form.kit_tag.size_key === 'custom' ? 'default' : 'outline'}
            onClick={() => setForm((f) => ({ ...f, kit_tag: { ...f.kit_tag, size_key: 'custom' } }))}>Custom</Button>
        </div>
        {form.kit_tag.size_key === 'custom' && (
          <div className="flex items-end gap-3 pt-2">
            <div>
              <Label className="text-xs">Width (in)</Label>
              <Input type="number" step="0.25" min={MIN_LABEL_IN} max={MAX_LABEL_IN} value={form.kit_tag.width_in}
                onChange={(e) => setForm((f) => ({ ...f, kit_tag: { ...f.kit_tag, width_in: e.target.value } }))} className="h-8 w-24 mt-1" />
            </div>
            <span className="pb-2 text-muted-foreground">x</span>
            <div>
              <Label className="text-xs">Height (in)</Label>
              <Input type="number" step="0.25" min={MIN_LABEL_IN} max={MAX_LABEL_IN} value={form.kit_tag.height_in}
                onChange={(e) => setForm((f) => ({ ...f, kit_tag: { ...f.kit_tag, height_in: e.target.value } }))} className="h-8 w-24 mt-1" />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-border pt-5" data-galv-tag-settings>
        <h4 className="font-semibold flex items-center gap-2"><Flame className="w-4 h-4 text-primary" />Galvanized QR Label (kettle tag)</h4>
        <p className="text-xs text-muted-foreground">
          The metal tag wired to a piece before it goes to the galvanizer. It carries the piece's own QR code (the same as its sticker),
          one tag per part for small parts. Printed at Paint, from Label Printing, or from Project → Pieces.
        </p>
        <Label>Kettle tag size</Label>
        <div className="flex flex-wrap gap-2">
          {LABEL_SIZE_PRESETS.map((p) => (
            <Button key={p.key} type="button" size="sm" variant={form.galv_tag.size_key === p.key ? 'default' : 'outline'}
              onClick={() => setForm((f) => ({ ...f, galv_tag: { size_key: p.key, width_in: p.widthIn, height_in: p.heightIn } }))}>
              {p.label}
            </Button>
          ))}
          <Button type="button" size="sm" variant={form.galv_tag.size_key === 'custom' ? 'default' : 'outline'}
            onClick={() => setForm((f) => ({ ...f, galv_tag: { ...f.galv_tag, size_key: 'custom' } }))}>Custom</Button>
        </div>
        {form.galv_tag.size_key === 'custom' && (
          <div className="flex items-end gap-3 pt-2">
            <div>
              <Label className="text-xs">Width (in)</Label>
              <Input type="number" step="0.25" min={MIN_LABEL_IN} max={MAX_LABEL_IN} value={form.galv_tag.width_in}
                onChange={(e) => setForm((f) => ({ ...f, galv_tag: { ...f.galv_tag, width_in: e.target.value } }))} className="h-8 w-24 mt-1" />
            </div>
            <span className="pb-2 text-muted-foreground">x</span>
            <div>
              <Label className="text-xs">Height (in)</Label>
              <Input type="number" step="0.25" min={MIN_LABEL_IN} max={MAX_LABEL_IN} value={form.galv_tag.height_in}
                onChange={(e) => setForm((f) => ({ ...f, galv_tag: { ...f.galv_tag, height_in: e.target.value } }))} className="h-8 w-24 mt-1" />
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2 border-t border-border pt-5" data-printer-settings>
        <h4 className="font-semibold flex items-center gap-2"><Printer className="w-4 h-4 text-primary" />Printers</h4>
        <p className="text-xs text-muted-foreground">
          Every label printer you have, of either kind. A tag can be sent to any of them from anywhere in SteelOS and printed from its
          queue (Shop Management → Label Printing). Kettle tag printers that use their own software (like LabeLase Producer) take a CSV.
        </p>
        {printers.length === 0 && <p className="text-sm text-muted-foreground">No printers added — tags print from the computer you're on.</p>}
        {printers.map((p, i) => (
          <div key={p.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_170px_150px_auto] items-center">
            <Input value={p.name} placeholder="Name, e.g. Paint kettle printer" aria-label={`Printer ${i + 1} name`}
              onChange={(e) => setPrinters((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className="h-8" />
            <Input value={p.location} placeholder="Where, e.g. Paint booth" aria-label={`Printer ${i + 1} location`}
              onChange={(e) => setPrinters((list) => list.map((x, j) => (j === i ? { ...x, location: e.target.value } : x)))} className="h-8" />
            <select value={p.kind} aria-label={`Printer ${i + 1} kind`} className="h-8 rounded-md border border-input bg-background px-2 text-sm"
              onChange={(e) => setPrinters((list) => list.map((x, j) => (j === i ? { ...x, kind: e.target.value } : x)))}>
              {Object.entries(PRINTER_KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
            <select value={p.output} aria-label={`Printer ${i + 1} output`} className="h-8 rounded-md border border-input bg-background px-2 text-sm"
              onChange={(e) => setPrinters((list) => list.map((x, j) => (j === i ? { ...x, output: e.target.value } : x)))}>
              <option value="pdf">Prints a PDF</option>
              <option value="csv">Takes a CSV file</option>
            </select>
            <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={`Remove ${p.name || 'printer'}`}
              onClick={() => setPrinters((list) => list.filter((_, j) => j !== i))}><X className="w-4 h-4" /></Button>
          </div>
        ))}
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setPrinters((l) => [...l, newPrinter('sticker')])}><Plus className="w-3.5 h-3.5" />QR sticker printer</Button>
          <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => setPrinters((l) => [...l, newPrinter('kettle')])}><Plus className="w-3.5 h-3.5" />Kettle tag printer</Button>
        </div>
      </div>

      <Button onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save label settings'}</Button>
    </div>
  );
}
