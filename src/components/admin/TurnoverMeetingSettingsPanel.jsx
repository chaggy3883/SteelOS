import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, RotateCcw, X, Loader2 } from 'lucide-react';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { DEFAULT_CHECKLIST } from '@/components/projects/turnoverReviewShared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';

const copyList = (list) => list.map((i) => ({ ...i }));
const shape = (list) => JSON.stringify(list.map(({ key, label, detail }) => ({ key, label, ...(detail ? { detail } : {}) })));
const sameAsStock = (list) => shape(list) === shape(DEFAULT_CHECKLIST);

// Admin → Turnover Meeting: the company's standard attendees and its
// standard Project Handoff checklist. Both start from what SteelOS ships
// (stock) and the company can change them; each new project gets a copy,
// which that project can still edit on its own Project Handoff tab.
export default function TurnoverMeetingSettingsPanel() {
  const { toast } = useToast();
  const [company, setCompany] = useState(null);
  const [attendees, setAttendees] = useState([]);
  const [newAttendee, setNewAttendee] = useState('');
  const [checklist, setChecklist] = useState(copyList(DEFAULT_CHECKLIST));
  const [newItem, setNewItem] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getEffectiveCompany()
      .then((c) => {
        setCompany(c);
        setAttendees(c?.turnover_meeting_standard_attendees || []);
        const own = c?.turnover_standard_checklist;
        setChecklist(Array.isArray(own) && own.length ? copyList(own) : copyList(DEFAULT_CHECKLIST));
      })
      .catch(() => setCompany(null))
      .finally(() => setLoading(false));
  }, []);

  const addAttendee = () => {
    const trimmed = newAttendee.trim();
    if (!trimmed) return;
    setAttendees((prev) => [...prev, trimmed]);
    setNewAttendee('');
  };

  const removeAttendee = (index) => {
    setAttendees((prev) => prev.filter((_, i) => i !== index));
  };

  const renameItem = (index, label) => setChecklist((list) => list.map((item, i) => (i === index ? { ...item, label } : item)));
  const moveItem = (index, delta) => setChecklist((list) => {
    const to = index + delta;
    if (to < 0 || to >= list.length) return list;
    const next = [...list];
    [next[index], next[to]] = [next[to], next[index]];
    return next;
  });
  const removeItem = (index) => setChecklist((list) => list.filter((_, i) => i !== index));
  const addItem = () => {
    const label = newItem.trim();
    if (!label) return;
    const key = `custom_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    setChecklist((list) => [...list, { key, label }]);
    setNewItem('');
  };

  const handleSave = async () => {
    if (!company?.id) {
      toast({ title: 'No active tenant to save settings for', variant: 'destructive' });
      return;
    }
    const cleaned = checklist.map((i) => ({ ...i, label: String(i.label || '').trim() })).filter((i) => i.label);
    setSaving(true);
    try {
      const updated = await db.entities.Company.update(company.id, {
        turnover_meeting_standard_attendees: attendees,
        // Unchanged from stock is saved as null, so it keeps following SteelOS's list.
        turnover_standard_checklist: sameAsStock(cleaned) ? null : cleaned,
      });
      setCompany(updated);
      setChecklist(cleaned);
      toast({ title: 'Turnover Meeting settings saved', description: 'New projects use these. Projects already started keep their own list.' });
    } catch {
      toast({ title: 'Unable to save settings', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48">
        <Loader2 className="w-6 h-6 text-primary animate-spin" />
      </div>
    );
  }

  const isStock = sameAsStock(checklist.map((i) => ({ ...i, label: String(i.label || '').trim() })));

  return (
    <div className="max-w-2xl space-y-8" data-turnover-settings>
      <section className="space-y-4">
        <div>
          <h3 className="text-lg font-semibold">Turnover Meeting — Required Attendees</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Standard list of required attendee names/roles for the Turnover / Contract Review meeting. Pre-fills a new
            project's attendee list — each project can still add, remove, or edit its own copy after that.
          </p>
        </div>

        <div className="space-y-2">
          {attendees.length === 0 && (
            <p className="text-sm text-muted-foreground">No standard attendees configured yet.</p>
          )}
          {attendees.map((name, index) => (
            <div key={`${name}-${index}`} className="flex items-center gap-2 rounded-lg border border-border p-2 pl-3">
              <span className="flex-1 text-sm">{name}</span>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => removeAttendee(index)} aria-label={`Remove ${name}`}>
                <X className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Input
            value={newAttendee}
            placeholder="e.g. Project Manager, Estimator, Shop Foreman"
            onChange={(e) => setNewAttendee(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addAttendee(); } }}
            className="h-9"
          />
          <Button variant="outline" onClick={addAttendee} disabled={!newAttendee.trim()}>
            <Plus className="w-4 h-4 mr-1" />Add
          </Button>
        </div>
      </section>

      <section className="space-y-4" data-turnover-standard-checklist>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold">Standard Project Handoff Checklist</h3>
            <p className="text-sm text-muted-foreground mt-1">
              The checklist every new project's Project Handoff starts with.
              {isStock ? ' This is the SteelOS stock list.' : ' Changed from the SteelOS stock list.'}
            </p>
          </div>
          {!isStock && (
            <Button variant="ghost" size="sm" className="gap-1.5 shrink-0" onClick={() => setChecklist(copyList(DEFAULT_CHECKLIST))}>
              <RotateCcw className="w-3.5 h-3.5" />Back to stock
            </Button>
          )}
        </div>
        <div className="space-y-1.5">
          {checklist.map((item, index) => (
            <div key={item.key} className="flex items-center gap-1.5">
              <Input value={item.label} onChange={(e) => renameItem(index, e.target.value)} className="h-9 flex-1" aria-label={`Checklist item ${index + 1}`} />
              {item.detail === 'tons' && <span className="text-[11px] text-muted-foreground shrink-0">asks tons</span>}
              <Button variant="ghost" size="icon" className="h-8 w-8" disabled={index === 0} onClick={() => moveItem(index, -1)} aria-label="Move up"><ArrowUp className="w-3.5 h-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" disabled={index === checklist.length - 1} onClick={() => moveItem(index, 1)} aria-label="Move down"><ArrowDown className="w-3.5 h-3.5" /></Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => removeItem(index)} aria-label={`Remove ${item.label}`}><X className="w-3.5 h-3.5" /></Button>
            </div>
          ))}
          {checklist.length === 0 && <p className="text-sm text-muted-foreground">No checklist items.</p>}
        </div>
        <div className="flex items-center gap-2">
          <Input
            value={newItem}
            placeholder="Add a checklist item"
            onChange={(e) => setNewItem(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addItem(); } }}
            className="h-9"
            aria-label="New checklist item"
          />
          <Button variant="outline" onClick={addItem} disabled={!newItem.trim()}>
            <Plus className="w-4 h-4 mr-1" />Add
          </Button>
        </div>
      </section>

      <Button onClick={handleSave} disabled={saving || !company?.id}>
        {saving ? 'Saving…' : 'Save'}
      </Button>
    </div>
  );
}
