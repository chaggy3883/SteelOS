import React, { useEffect, useState } from 'react';
import { Folder, Plus, RotateCcw, X, Loader2 } from 'lucide-react';
import { db } from '@/api/apiClient';
import { getEffectiveCompany } from '@/lib/tenantContext';
import { BASE_PROJECT_FOLDERS } from '@/lib/projectFolders';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';

const copyList = (list) => list.map((f) => ({ name: f.name, document_type: f.document_type || 'other' }));
const shape = (list) => JSON.stringify(copyList(list));
const sameAsStock = (list) => shape(list) === shape(BASE_PROJECT_FOLDERS);
const DOC_TYPES = [...new Set([...BASE_PROJECT_FOLDERS.map((f) => f.document_type), 'other'])].sort();
const typeLabel = (t) => String(t).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bAisc\b/, 'AISC').replace(/\bLeed\b/, 'LEED').replace(/\bRfi\b/, 'RFI');

// Admin → Project Folders: the standard job folders every new project gets
// (and any project missing one gets when it's opened). Starts as the SteelOS
// stock list; the company can rename, add or remove folders. Folders already
// on existing projects aren't renamed or deleted by a change here.
export default function ProjectFoldersSettingsPanel() {
  const { toast } = useToast();
  const [company, setCompany] = useState(null);
  const [folders, setFolders] = useState(copyList(BASE_PROJECT_FOLDERS));
  const [newName, setNewName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getEffectiveCompany()
      .then((c) => {
        setCompany(c);
        const own = c?.standard_project_folders;
        setFolders(Array.isArray(own) && own.length ? copyList(own) : copyList(BASE_PROJECT_FOLDERS));
      })
      .catch(() => setCompany(null))
      .finally(() => setLoading(false));
  }, []);

  const update = (index, patch) => setFolders((list) => list.map((f, i) => (i === index ? { ...f, ...patch } : f)));
  const remove = (index) => setFolders((list) => list.filter((_, i) => i !== index));
  const add = () => {
    const name = newName.trim().replace(/[\\/]+/g, '-');
    if (!name) return;
    if (folders.some((f) => f.name.toLowerCase() === name.toLowerCase())) {
      toast({ title: 'That folder is already on the list', variant: 'destructive' });
      return;
    }
    setFolders((list) => [...list, { name, document_type: 'other' }]);
    setNewName('');
  };

  const save = async () => {
    if (!company?.id) return;
    const cleaned = folders
      .map((f) => ({ name: String(f.name || '').trim().replace(/[\\/]+/g, '-'), document_type: f.document_type || 'other' }))
      .filter((f) => f.name);
    const names = cleaned.map((f) => f.name.toLowerCase());
    if (new Set(names).size !== names.length) {
      toast({ title: 'Two folders have the same name', variant: 'destructive' });
      return;
    }
    if (!cleaned.length) {
      toast({ title: 'Keep at least one folder', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const updated = await db.entities.Company.update(company.id, { standard_project_folders: sameAsStock(cleaned) ? null : cleaned });
      setCompany(updated);
      setFolders(cleaned);
      toast({ title: 'Standard folders saved', description: 'New projects get these. Existing projects keep their folders and gain any new ones when opened.' });
    } catch {
      toast({ title: 'Unable to save folders', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-48"><Loader2 className="w-6 h-6 text-primary animate-spin" /></div>;
  }

  const isStock = sameAsStock(folders);
  const sorted = folders.map((f, index) => ({ f, index })).sort((a, b) => a.f.name.localeCompare(b.f.name, undefined, { numeric: true, sensitivity: 'base' }));

  return (
    <div className="max-w-3xl space-y-4" data-project-folder-settings>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold">Standard Project Folders</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Every project's Files tab starts with these folders (shown A–Z).
            {isStock ? ' This is the SteelOS stock list.' : ' Changed from the SteelOS stock list.'}
            {' '}Anyone can still add folders inside a project.
          </p>
        </div>
        {!isStock && (
          <Button variant="ghost" size="sm" className="gap-1.5 shrink-0" onClick={() => setFolders(copyList(BASE_PROJECT_FOLDERS))}>
            <RotateCcw className="w-3.5 h-3.5" />Back to stock
          </Button>
        )}
      </div>

      <div className="steel-card divide-y divide-border">
        {sorted.map(({ f, index }) => (
          <div key={index} className="flex items-center gap-2 p-2">
            <Folder className="w-4 h-4 text-muted-foreground shrink-0" />
            <Input value={f.name} onChange={(e) => update(index, { name: e.target.value })} className="h-9 flex-1" aria-label={`Folder ${index + 1} name`} />
            <select
              value={f.document_type}
              onChange={(e) => update(index, { document_type: e.target.value })}
              className="h-9 rounded-md border border-input bg-background px-2 text-sm w-48"
              aria-label={`Document type for ${f.name}`}
              title="Files dropped in this folder are filed as this document type"
            >
              {DOC_TYPES.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
            </select>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => remove(index)} aria-label={`Remove ${f.name}`}><X className="w-3.5 h-3.5" /></Button>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <Input
          value={newName}
          placeholder="Add a folder, e.g. Safety Plans"
          onChange={(e) => setNewName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
          className="h-9"
          aria-label="New folder name"
        />
        <Button variant="outline" onClick={add} disabled={!newName.trim()}><Plus className="w-4 h-4 mr-1" />Add</Button>
      </div>

      <Button onClick={save} disabled={saving || !company?.id}>{saving ? 'Saving…' : 'Save'}</Button>
    </div>
  );
}
