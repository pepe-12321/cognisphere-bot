import { useRef, useState } from 'react';
import { ClipboardCopy, Download, FileJson, Upload } from 'lucide-react';
import {
  buildAgentTemplate,
  downloadAgentTemplate,
  parseAgentTemplate,
} from '../../lib/agentTemplates';
import {
  buildWorkspaceBundle,
  downloadWorkspaceBundle,
  parseWorkspaceBundle,
  type WorkspaceBundle,
} from '../../lib/workspaceBundle';
import { TEAM_PACKS } from '../../lib/teamPacks';
import { copyToClipboard } from '../../lib/utils';
import { useWorkspace } from '../../providers/workspace/WorkspaceProvider';
import { Button } from '../ui/Button';
import { Textarea } from '../ui/Field';
import { useToast } from '../ui/Toast';

export function AgentTemplatesSettings() {
  const toast = useToast();
  const { currentAgent, agents, skills, routines, actions } = useWorkspace();
  const [pasteText, setPasteText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bundleInputRef = useRef<HTMLInputElement>(null);

  const activeBot = currentAgent && currentAgent.kind !== 'group' ? currentAgent : null;

  const handleExportBundle = () => {
    const bundle = buildWorkspaceBundle(agents, skills, routines);
    if (bundle.bots.length === 0 && bundle.skills.length === 0 && (bundle.routines?.length ?? 0) === 0) {
      toast.error('No hay bots, habilidades ni rutinas para exportar.');
      return;
    }
    downloadWorkspaceBundle(bundle);
    toast.success(
      `Biblioteca exportada: ${bundle.bots.length} ${bundle.bots.length === 1 ? 'bot' : 'bots'}, ${bundle.skills.length} ${bundle.skills.length === 1 ? 'habilidad' : 'habilidades'} y ${bundle.routines?.length ?? 0} ${(bundle.routines?.length ?? 0) === 1 ? 'rutina' : 'rutinas'}.`,
    );
  };

  const importBundleData = (bundle: WorkspaceBundle) => {
    const knownSkills = new Map(
      skills.map((skill) => [skill.name.toLocaleLowerCase('es'), skill.id]),
    );
    let createdSkills = 0;
    for (const skill of bundle.skills) {
      const key = skill.name.toLocaleLowerCase('es');
      if (knownSkills.has(key)) continue;
      const id = actions.createSkill({
        name: skill.name,
        description: skill.description,
        instructions: skill.instructions,
        toolNames: skill.toolNames,
        enabled: skill.enabled,
      });
      if (id) {
        knownSkills.set(key, id);
        createdSkills += 1;
      }
    }
    const taken = new Set(
      agents
        .filter((agent) => agent.kind !== 'group')
        .map((agent) => agent.name.trim().toLocaleLowerCase('es')),
    );
    const botIdByName = new Map(
      agents
        .filter((agent) => agent.kind !== 'group')
        .map((agent) => [agent.name.trim().toLocaleLowerCase('es'), agent.id] as const),
    );
    let createdBots = 0;
    for (const bot of bundle.bots) {
      let name = bot.name;
      let counter = 1;
      while (taken.has(name.toLocaleLowerCase('es'))) {
        const suffix = counter === 1 ? ' (importado)' : ` (importado ${counter})`;
        name = `${bot.name.slice(0, Math.max(2, 48 - suffix.length))}${suffix}`;
        counter += 1;
      }
      const skillIds = bot.skillNames
        .map((skillName) => knownSkills.get(skillName.toLocaleLowerCase('es')))
        .filter((id): id is string => Boolean(id));
      const created = actions.createAgent({
        name,
        description: bot.description,
        systemPrompt: bot.systemPrompt,
        color: bot.color,
        avatar: bot.avatar,
        skillIds,
        silentTools: bot.silentTools,
        autonomy: bot.autonomy ?? 'assisted',
      });
      if (created) {
        taken.add(name.toLocaleLowerCase('es'));
        botIdByName.set(name.toLocaleLowerCase('es'), created);
        createdBots += 1;
      }
    }
    let createdRoutines = 0;
    for (const routine of bundle.routines ?? []) {
      const agentId = botIdByName.get(routine.agentName.toLocaleLowerCase('es'));
      if (!agentId) continue;
      const created = actions.createRoutine({
        name: routine.name,
        agentId,
        prompt: routine.prompt,
        intervalMinutes: routine.intervalMinutes,
        enabled: routine.enabled,
      });
      if (created) createdRoutines += 1;
    }
    return { createdBots, createdSkills, createdRoutines };
  };

  const handleImportBundle = (raw: string) => {
    setError(null);
    try {
      const bundle = parseWorkspaceBundle(raw);
      const { createdBots, createdSkills, createdRoutines } = importBundleData(bundle);
      if (bundleInputRef.current) bundleInputRef.current.value = '';
      toast.success(
        `Biblioteca importada: ${createdBots} ${createdBots === 1 ? 'bot nuevo' : 'bots nuevos'}, ${createdSkills} ${createdSkills === 1 ? 'habilidad nueva' : 'habilidades nuevas'} y ${createdRoutines} ${createdRoutines === 1 ? 'rutina nueva' : 'rutinas nuevas'}.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo importar la biblioteca.');
    }
  };

  const handleImportPack = (packId: string) => {
    const pack = TEAM_PACKS.find((item) => item.meta.id === packId);
    if (!pack) return;
    setError(null);
    try {
      const { createdBots, createdSkills, createdRoutines } = importBundleData(pack);
      toast.success(
        `Pack «${pack.meta.name}» añadido: ${createdBots} bots, ${createdSkills} habilidades y ${createdRoutines} rutinas.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo importar el pack.');
    }
  };

  const handleBundleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > 2 * 1024 * 1024) {
      setError('El paquete es demasiado grande (máximo 2 MB).');
      return;
    }
    try {
      handleImportBundle(await file.text());
    } catch {
      setError('No se pudo leer el archivo de biblioteca.');
    }
  };

  const handleImport = (raw: string) => {
    setError(null);
    try {
      const template = parseAgentTemplate(raw);
      const taken = new Set(
        agents
          .filter((agent) => agent.kind !== 'group')
          .map((agent) => agent.name.trim().toLocaleLowerCase('es')),
      );
      let name = template.name;
      let counter = 1;
      while (taken.has(name.toLocaleLowerCase('es'))) {
        const suffix = counter === 1 ? ' (importado)' : ` (importado ${counter})`;
        name = `${template.name.slice(0, 48 - suffix.length)}${suffix}`;
        counter += 1;
      }
      const knownSkills = new Map(skills.map((skill) => [skill.name.toLocaleLowerCase('es'), skill.id]));
      const skillIds: string[] = [];
      for (const skill of template.skills) {
        const key = skill.name.toLocaleLowerCase('es');
        let id = knownSkills.get(key);
        if (!id) {
          id = actions.createSkill({
            name: skill.name,
            description: skill.description,
            instructions: skill.instructions,
            toolNames: skill.toolNames,
            enabled: true,
          }) ?? undefined;
          if (id) knownSkills.set(key, id);
        }
        if (id) skillIds.push(id);
      }
      const createdId = actions.createAgent({
        name,
        description: template.description,
        systemPrompt: template.systemPrompt,
        color: template.color,
        avatar: template.avatar,
        skillIds,
      });
      if (!createdId) {
        setError('No se pudo crear el bot importado. Revisa el nombre y la plantilla.');
        return;
      }
      setPasteText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      toast.success(
        `Plantilla importada: bot «${name}» creado${skillIds.length ? ` con ${skillIds.length} ${skillIds.length === 1 ? 'habilidad' : 'habilidades'}` : ''}.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'No se pudo importar la plantilla.');
    }
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (file.size > 512 * 1024) {
      setError('La plantilla es demasiado grande (máximo 512 KB).');
      return;
    }
    try {
      handleImport(await file.text());
    } catch {
      setError('No se pudo leer el archivo de plantilla.');
    }
  };

  const handleExport = () => {
    if (!activeBot) {
      toast.error('Selecciona un bot (no un grupo) como agente activo para exportarlo.');
      return;
    }
    const template = buildAgentTemplate(activeBot, skills);
    downloadAgentTemplate(template);
    toast.success(`Plantilla de «${activeBot.name}» exportada.`);
  };

  const handleCopy = async () => {
    if (!activeBot) {
      toast.error('Selecciona un bot activo para copiar su plantilla.');
      return;
    }
    const template = buildAgentTemplate(activeBot, skills);
    const ok = await copyToClipboard(JSON.stringify(template, null, 2));
    if (ok) toast.success('Plantilla JSON copiada al portapapeles.');
    else toast.error('No se pudo copiar la plantilla.');
  };

  return (
    <section className="overflow-hidden rounded-xl border border-line bg-panel">
      <div className="flex items-start justify-between gap-4 border-b border-line px-4 py-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[13.5px] font-semibold tracking-[-0.012em] text-ink">
            <span className="text-ink-4">
              <FileJson className="h-4 w-4" strokeWidth={1.8} />
            </span>
            Plantillas de bots
          </h2>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-3">
            Exporta la identidad, prompt y habilidades de un bot como JSON, o importa una plantilla
            para crear una copia local. No incluye conversaciones, memoria aprendida ni credenciales.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleCopy()}
            disabled={!activeBot}
          >
            <ClipboardCopy className="h-3.5 w-3.5" />
            Copiar JSON
          </Button>
          <Button size="sm" variant="secondary" onClick={handleExport} disabled={!activeBot}>
            <Download className="h-3.5 w-3.5" />
            Exportar activo
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleExportBundle}
            disabled={agents.length === 0 && skills.length === 0}
          >
            <Download className="h-3.5 w-3.5" />
            Exportar biblioteca
          </Button>
        </div>
      </div>

      <div className="space-y-3 px-5 py-5 sm:px-6">
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-[#4d2b25] bg-danger-soft/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-danger-strong"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.cognisphere-bot.json,application/json"
            className="sr-only"
            onChange={(event) => void handleFile(event.target.files?.[0])}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            Importar desde archivo…
          </Button>
          <input
            ref={bundleInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(event) => void handleBundleFile(event.target.files?.[0])}
          />
          <Button
            size="sm"
            variant="secondary"
            onClick={() => bundleInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5" />
            Importar biblioteca…
          </Button>
          <span className="text-[11.5px] text-ink-4">
            {activeBot
              ? `Bot activo para exportar: ${activeBot.name}`
              : 'Selecciona un bot en el chat para exportar su plantilla.'}
          </span>
        </div>

        <Textarea
          label="O pega aquí una plantilla JSON"
          value={pasteText}
          onChange={(event) => setPasteText(event.target.value)}
          placeholder='{ "format": "cognisphere-agent-template", "version": 1, "name": "Revisor", ... }'
          rows={4}
          hint={`${pasteText.length} caracteres`}
          className="min-h-[100px] font-mono text-[11.5px] leading-relaxed"
        />
        <div className="flex justify-end">
          <Button
            size="sm"
            onClick={() => handleImport(pasteText)}
            disabled={!pasteText.trim()}
          >
            <Upload className="h-3.5 w-3.5" />
            Importar desde texto
          </Button>
        </div>
        <p className="text-[11.5px] leading-relaxed text-ink-4">
          Las plantillas se procesan solo en tu equipo. Al importar se crea un bot nuevo con nombre
          único; las habilidades incluidas se reutilizan por nombre o se añaden a tu biblioteca
          local. «Exportar biblioteca» genera un paquete con todos tus bots y habilidades (sin
          conversaciones, memoria ni credenciales) que puedes importar en otro equipo.
        </p>

        <div className="border-t border-line pt-4">
          <p className="text-[12px] font-medium text-ink-2">Packs de equipo listos para usar</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-ink-4">
            Añade un equipo completo (bots, habilidades y rutinas) con un clic. Puedes editar o
            borrar cualquier elemento después.
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {TEAM_PACKS.map((pack) => (
              <div
                key={pack.meta.id}
                className="flex flex-col rounded-xl border border-line bg-panel/40 p-3"
                data-team-pack={pack.meta.id}
              >
                <p className="text-[12px] font-semibold text-ink">{pack.meta.name}</p>
                <p className="mt-1 flex-1 text-[11px] leading-relaxed text-ink-4">
                  {pack.meta.description}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-4">
                    {pack.bots.length} bots · {pack.skills.length} skills · {pack.routines?.length ?? 0} rutinas
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleImportPack(pack.meta.id)}
                    className="h-7 rounded-lg px-2.5 text-[11px]"
                  >
                    <Upload className="h-3 w-3" />
                    Añadir pack
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
