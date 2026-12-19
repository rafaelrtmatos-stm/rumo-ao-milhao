// ============================================================
// JUNÇÃO CONTRATOS → RUMO AO MILHÃO (fase 2)
//
// Endpoints próprios do aplicativo Contratos, portados das funções
// serverless do repo `contratos` (api/contracts/*, api/saved-parties.ts,
// api/auth/users.ts, api/assinar/[token].ts) para dentro da API do Rumo.
//
// Como o Rumo tem DOIS hosts da mesma API — a função única da Vercel
// (api/index.ts) e o servidor Express local/build (server/server.ts) —
// os handlers vivem neste módulo compartilhado e são montados nos dois,
// sem alterar o vercel.json (que manda todo /api/* para api/index.ts).
//
// AUTENTICAÇÃO: login ÚNICO, o do Rumo. Cada host injeta um
// `resolveUser(req)` que lê a identidade do jeito que o próprio host já
// validou (JWT assinado com o MESMO segredo que o host usa no login /
// sessão local). NENHUM segredo novo é criado aqui e nenhum fallback
// fixo é introduzido. Permissões seguem o usuário do Rumo
// (localUsersService): admin passa em tudo; não-admin só tem
// 'gerenciar_contratos' quando a permissão da seção "contratos" do
// Rumo não está desligada — mesmo mapeamento do RumoAuthProvider no
// front (src/contratos/utils/authContext.tsx). 'excluir_contratos'
// fica restrito a admin, igual ao front.
//
// DADOS: contratos/assinaturas/partes salvas vivem no Supabase e são
// acessados com a SUPABASE_SERVICE_ROLE_KEY (bypassa RLS), como no app
// Contratos original. Sem essa variável no servidor, os endpoints de
// dados respondem 500 com mensagem clara — a prévia/produção na Vercel
// PRECISA dela configurada (só no servidor, nunca no front).
// ============================================================

import { Router } from "express";
import { createClient } from "@supabase/supabase-js";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { localUsersService, type LocalUser } from "./localUsersService.js";

export interface ContratosAuthUser {
  id: string;
  email?: string;
  isAdmin?: boolean;
}

export type ResolveContratosUser = (
  req: any
) => ContratosAuthUser | null | Promise<ContratosAuthUser | null>;

interface ContratosAuth {
  id: string;
  email: string;
  isAdmin: boolean;
  permissions: Record<string, boolean>;
}

// ------------------------------------------------------------
// Supabase (service role) — mesmo papel do getAdminClient() do
// api/_shared.ts original do Contratos.
// ------------------------------------------------------------
function getAdminClient() {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY ou VITE_SUPABASE_URL não configurados no servidor."
    );
  }
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

// ------------------------------------------------------------
// Mapeamento ContractData (app) <-> linha da tabela `contracts`.
// Cópia server-side idêntica à de api/contracts/_mapping.ts do repo
// contratos (que por sua vez espelha src/utils/contractsRepository.ts).
// ------------------------------------------------------------
const MONTH_NAMES_PT = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

function contractToRow(contract: any) {
  return {
    id: contract.id,
    tipo: contract.tipo,
    subcategoria: contract.subcategoria ?? null,
    titulo: contract.titulo,
    numero_contrato: contract.numeroContrato,
    status: contract.status,

    cidade_foro: contract.cidadeForo,
    uf_foro: contract.ufForo,
    cidade_assinatura: contract.cidadeAssinatura,
    uf_assinatura: contract.ufAssinatura,

    vendedor: contract.vendedor,
    comprador: contract.comprador,
    compradores_adicionais: contract.compradoresAdicionais ?? null,

    imovel: contract.imovel ?? null,
    bem_outros: contract.bemOutros ?? null,
    objeto_descricao: contract.objetoDescricao ?? null,

    valor_total: contract.valorTotal,
    valor_total_extenso: contract.valorTotalExtenso ?? null,
    venda_vista: contract.vendaVista ?? null,
    venda_parcelada: contract.vendaParcelada ?? null,
    exclusividade: contract.exclusividade ?? null,

    clausulas_extras: contract.clausulasExtras ?? null,
    modalidade_assinatura: contract.modalidadeAssinatura ?? null,
    testemunhas: {
      testemunha1: contract.testemunha1 ?? null,
      testemunha2: contract.testemunha2 ?? null,
      testemunha3: contract.testemunha3 ?? null,
    },
  };
}

function contractFromRow(row: any) {
  const dataBase = row.data_criacao || row.created_at;
  let diaAss: string | undefined = row.dia_assinatura;
  let mesAss: string | undefined = row.mes_extenso_assinatura;
  let anoAss: string | undefined = row.ano_assinatura;

  if ((!diaAss || !mesAss || !anoAss) && dataBase) {
    try {
      const d = new Date(dataBase);
      if (!isNaN(d.getTime())) {
        diaAss = diaAss || String(d.getDate()).padStart(2, "0");
        mesAss = mesAss || MONTH_NAMES_PT[d.getMonth()];
        anoAss = anoAss || String(d.getFullYear());
      }
    } catch {
      // fallback ignore
    }
  }

  return {
    id: row.id,
    tipo: row.tipo,
    subcategoria: row.subcategoria ?? undefined,
    titulo: row.titulo,
    numeroContrato: row.numero_contrato,
    dataCriacao: row.created_at,
    status: row.status,

    cidadeForo: row.cidade_foro,
    ufForo: row.uf_foro,
    cidadeAssinatura: row.cidade_assinatura,
    ufAssinatura: row.uf_assinatura,
    diaAssinatura: diaAss,
    mesExtensoAssinatura: mesAss,
    anoAssinatura: anoAss,

    vendedor: row.vendedor,
    comprador: row.comprador,
    compradoresAdicionais: row.compradores_adicionais ?? undefined,
    temMaisCompradores: !!(row.compradores_adicionais && row.compradores_adicionais.length),

    imovel: row.imovel ?? undefined,
    bemOutros: row.bem_outros ?? undefined,
    objetoDescricao: row.objeto_descricao ?? undefined,
    objetoIdentificacao: row.objeto_identificacao ?? undefined,
    objetoEstadoConservacao: row.objeto_estado_conservacao ?? undefined,

    valorTotal: Number(row.valor_total),
    valorTotalExtenso: row.valor_total_extenso ?? undefined,
    vendaVista: row.venda_vista ?? undefined,
    vendaParcelada: row.venda_parcelada ?? undefined,
    exclusividade: row.exclusividade ?? undefined,
    varianteExclusividade: row.variante_exclusividade ?? (row.exclusividade ? "sem_conjuge" : undefined),

    clausulasExtras: row.clausulas_extras ?? undefined,
    modalidadeAssinatura: row.modalidade_assinatura ?? undefined,
    testemunha1: row.testemunhas?.testemunha1 ?? undefined,
    testemunha2: row.testemunhas?.testemunha2 ?? undefined,
    testemunha3: row.testemunhas?.testemunha3 ?? undefined,

    documentoStoragePath: row.documento_storage_path ?? undefined,
    documentoUrl: row.documento_url ?? undefined,

    assinaturas: [] as any[], // carregadas separadamente (merge no GET /contracts)
  };
}

function signatureFromRow(row: any) {
  return {
    role: row.role,
    signerIndex: row.signer_index ?? undefined,
    nomeSignatario: row.nome_signatario,
    documentoSignatario: row.documento_signatario,
    assinaturaDataUrl: row.assinatura_url,
    assinadoEm: row.assinado_em,
    hashAutenticacao: row.hash_autenticacao,
    ipAssinatura: row.ip_assinatura ?? undefined,
    metadadosNavegador: row.metadados_navegador,
    meioAutenticacao: row.meio_autenticacao ?? undefined,
  };
}

// Formato público de usuário (adaptador /api/auth/users): NUNCA inclui
// password_hash — mesmo cuidado do toPublicUser() original do Contratos.
function toPublicUser(row: LocalUser) {
  return {
    id: row.id,
    email: row.email,
    is_admin: row.is_admin,
    permissions: row.permissions ?? {},
    profile: row.profile ?? {},
    created_at: row.created_at ? new Date(row.created_at).toISOString() : undefined,
  };
}

// ============================================================
// Router principal — montar em /api nos dois hosts.
// ============================================================
export function createContratosRouter(resolveUser: ResolveContratosUser) {
  const router = Router();

  async function buildAuth(req: any): Promise<ContratosAuth | null> {
    const base = await resolveUser(req);
    if (!base?.id) return null;
    let row: LocalUser | null = null;
    try {
      row = await localUsersService.findById(base.id);
    } catch {
      row = null;
    }
    return {
      id: base.id,
      email: row?.email ?? base.email ?? "",
      isAdmin: !!(base.isAdmin || row?.is_admin),
      permissions: row?.permissions ?? {},
    };
  }

  const requireAuthMw = async (req: any, res: any, next: any) => {
    const auth = await buildAuth(req);
    if (!auth) {
      res.status(401).json({ error: "Não autenticado." });
      return;
    }
    req.contratosAuth = auth as ContratosAuth;
    next();
  };

  const requireAdminMw = (req: any, res: any, next: any) => {
    if (!req.contratosAuth?.isAdmin) {
      res.status(403).json({ error: "Apenas administradores podem fazer isso." });
      return;
    }
    next();
  };

  // Mesmo mapeamento de permissões do front (RumoAuthProvider):
  // admin = tudo; não-admin: gerenciar_contratos segue a permissão da
  // seção "contratos" do Rumo (ligada por padrão); excluir_contratos
  // é só de admin.
  const requirePermissionMw =
    (permissionKey: "gerenciar_contratos" | "excluir_contratos") =>
    (req: any, res: any, next: any) => {
      const auth = req.contratosAuth as ContratosAuth;
      if (auth?.isAdmin) return next();
      const allowed =
        permissionKey === "gerenciar_contratos"
          ? auth?.permissions?.["contratos"] !== false
          : false;
      if (!allowed) {
        res.status(403).json({ error: "Você não tem permissão para fazer isso." });
        return;
      }
      next();
    };

  // ----------------------------------------------------------
  // GET /api/contracts — lista contratos ativos (com assinaturas)
  // ----------------------------------------------------------
  router.get("/contracts", requireAuthMw, async (_req: any, res: any) => {
    try {
      const supabase = getAdminClient();
      const { data, error } = await supabase
        .from("contracts")
        .select("*")
        .is("deleted_at", null)
        .order("created_at", { ascending: false });

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      const contracts = (data ?? []).map(contractFromRow);

      // Carrega as assinaturas reais de cada contrato (senão o selo
      // digital fica sempre "pendente" no front, mesmo já assinado).
      if (contracts.length > 0) {
        const { data: allSignatures, error: sigError } = await supabase
          .from("contract_signatures")
          .select("*")
          .in("contract_id", contracts.map((c: any) => c.id))
          .order("assinado_em", { ascending: true });

        if (!sigError && allSignatures) {
          const byContract = new Map<string, any[]>();
          for (const row of allSignatures as any[]) {
            const list = byContract.get(row.contract_id) ?? [];
            list.push(signatureFromRow(row));
            byContract.set(row.contract_id, list);
          }
          for (const c of contracts) {
            c.assinaturas = byContract.get(c.id) ?? [];
          }
        }
      }

      res.status(200).json({ contracts });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  // ----------------------------------------------------------
  // POST /api/contracts — cria/atualiza um contrato (upsert)
  // ----------------------------------------------------------
  router.post(
    "/contracts",
    requireAuthMw,
    requirePermissionMw("gerenciar_contratos"),
    async (req: any, res: any) => {
      try {
        const contract = (req.body ?? {}) as any;
        if (!contract.id) {
          res.status(400).json({ error: "Contrato sem id." });
          return;
        }

        const supabase = getAdminClient();
        // owner_id NÃO é gravado com o id do login local: ele guardava
        // um auth.uid() do Supabase Auth e políticas de RLS/Storage
        // comparam com auth.uid() — mesma decisão do endpoint original.
        const row = contractToRow(contract);

        const { data, error } = await supabase
          .from("contracts")
          .upsert(row, { onConflict: "id" })
          .select()
          .single();
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }

        // Sincroniza parcelas (venda parcelada)
        if (contract.vendaParcelada?.parcelas?.length) {
          await supabase.from("contract_installments").delete().eq("contract_id", contract.id);
          const { error: instError } = await supabase.from("contract_installments").insert(
            contract.vendaParcelada.parcelas.map((p: any) => ({
              contract_id: contract.id,
              numero: p.numero,
              valor: p.valor,
              data_vencimento: p.dataVencimento,
            }))
          );
          if (instError) {
            res.status(500).json({ error: instError.message });
            return;
          }
        }

        const persisted = contractFromRow(data);
        // fromRow() sempre devolve assinaturas: [] (carregadas à
        // parte). Sem isto, o corretor "perdia" a assinatura
        // recém-registrada em memória até recarregar a página.
        persisted.assinaturas = contract.assinaturas ?? [];

        res.status(200).json({ contract: persisted });
      } catch (e: any) {
        res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
      }
    }
  );

  // ----------------------------------------------------------
  // DELETE /api/contracts?id=... — soft-delete (vai pra lixeira)
  // ----------------------------------------------------------
  router.delete(
    "/contracts",
    requireAuthMw,
    requirePermissionMw("excluir_contratos"),
    async (req: any, res: any) => {
      const { id } = (req.query ?? {}) as { id?: string };
      if (!id) {
        res.status(400).json({ error: "id é obrigatório." });
        return;
      }

      try {
        const supabase = getAdminClient();
        const { error: softError } = await supabase
          .from("contracts")
          .update({ deleted_at: new Date().toISOString() })
          .eq("id", id);

        // Se a coluna deleted_at não existir ou falhar por schema,
        // faz hard delete direto como fallback (mesmo comportamento
        // do endpoint original).
        if (softError) {
          console.warn("Soft delete falhou, tentando exclusão direta:", softError);
          const { error: hardError } = await supabase.from("contracts").delete().eq("id", id);
          if (hardError) {
            res.status(500).json({ error: hardError.message });
            return;
          }
        }

        res.status(200).json({ ok: true });
      } catch (e: any) {
        res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
      }
    }
  );

  // ----------------------------------------------------------
  // GET /api/contracts/signatures?contractId=... — lista assinaturas
  // POST /api/contracts/signatures?contractId=... — grava assinatura
  // (assinaturas registradas DENTRO do app, com login; o fluxo
  // público por link /assinar/:token usa RPCs do Supabase direto do
  // navegador, como já era na fase 1)
  // ----------------------------------------------------------
  router.get("/contracts/signatures", requireAuthMw, async (req: any, res: any) => {
    const { contractId } = (req.query ?? {}) as { contractId?: string };
    if (!contractId) {
      res.status(400).json({ error: "contractId é obrigatório." });
      return;
    }

    try {
      const supabase = getAdminClient();
      const { data, error } = await supabase
        .from("contract_signatures")
        .select("*")
        .eq("contract_id", contractId)
        .order("assinado_em", { ascending: true });

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      res.status(200).json({ signatures: (data ?? []).map(signatureFromRow) });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  router.post("/contracts/signatures", requireAuthMw, async (req: any, res: any) => {
    const { contractId } = (req.query ?? {}) as { contractId?: string };
    if (!contractId) {
      res.status(400).json({ error: "contractId é obrigatório." });
      return;
    }

    try {
      const signature = (req.body ?? {}) as Record<string, any>;
      const supabase = getAdminClient();

      // O `assinado_em` REAL gravado é o do banco (DEFAULT NOW() /
      // trigger no servidor), nunca um timestamp vindo do dispositivo
      // de quem assina. Por isso `assinadoEm`, se vier, é ignorado.
      const { data, error } = await supabase
        .from("contract_signatures")
        .insert({
          contract_id: contractId,
          role: signature.role,
          signer_index: signature.signerIndex ?? null,
          nome_signatario: signature.nomeSignatario,
          documento_signatario: signature.documentoSignatario,
          assinatura_url: signature.assinaturaDataUrl,
          hash_autenticacao: signature.hashAutenticacao,
          ip_assinatura: signature.ipAssinatura ?? null,
          metadados_navegador: signature.metadadosNavegador,
          meio_autenticacao: signature.meioAutenticacao ?? null,
        })
        .select("assinado_em")
        .single();

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      res.status(200).json({ assinadoEm: data.assinado_em });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  // ----------------------------------------------------------
  // Lixeira: GET lista (+ expurgo preguiçoso), POST restaura,
  // DELETE apaga definitivamente. O soft-delete em si é o
  // DELETE /api/contracts acima.
  // ----------------------------------------------------------
  router.get("/contracts/trash", requireAuthMw, async (_req: any, res: any) => {
    try {
      const supabase = getAdminClient();

      // Expurgo preguiçoso: descarta de vez o que passou de 30 dias.
      // Se a função não existir no banco, só não limpa desta vez.
      try {
        await supabase.rpc("purge_expired_trashed_contracts");
      } catch {
        // segue mesmo assim
      }

      const { data, error } = await supabase
        .from("contracts")
        .select("*")
        .not("deleted_at", "is", null)
        .order("deleted_at", { ascending: false });

      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }

      const trashed = (data ?? []).map((row: any) => ({
        contract: contractFromRow(row),
        deletedAt: row.deleted_at,
      }));
      res.status(200).json({ trashed });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  router.post(
    "/contracts/trash",
    requireAuthMw,
    requirePermissionMw("excluir_contratos"),
    async (req: any, res: any) => {
      const { id } = (req.query ?? {}) as { id?: string };
      if (!id) {
        res.status(400).json({ error: "id é obrigatório." });
        return;
      }

      try {
        const supabase = getAdminClient();
        const { error } = await supabase
          .from("contracts")
          .update({ deleted_at: null })
          .eq("id", id);
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        res.status(200).json({ ok: true });
      } catch (e: any) {
        res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
      }
    }
  );

  router.delete(
    "/contracts/trash",
    requireAuthMw,
    requirePermissionMw("excluir_contratos"),
    async (req: any, res: any) => {
      const { id } = (req.query ?? {}) as { id?: string };
      if (!id) {
        res.status(400).json({ error: "id é obrigatório." });
        return;
      }

      try {
        const supabase = getAdminClient();
        const { error } = await supabase.from("contracts").delete().eq("id", id);
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        res.status(200).json({ ok: true });
      } catch (e: any) {
        res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
      }
    }
  );

  // ----------------------------------------------------------
  // Partes salvas (contatos reutilizáveis):
  // GET /api/saved-parties, POST (upsert), DELETE ?id=...
  // ----------------------------------------------------------
  router.get("/saved-parties", requireAuthMw, async (_req: any, res: any) => {
    try {
      const supabase = getAdminClient();
      const { data, error } = await supabase
        .from("saved_parties")
        .select("*")
        .order("nome", { ascending: true });
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.status(200).json({
        parties: (data ?? []).map((row: any) => ({
          id: row.id,
          nome: row.nome,
          cpfCnpj: row.cpf_cnpj ?? undefined,
          data: row.data,
          criadoEm: row.created_at,
        })),
      });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  router.post("/saved-parties", requireAuthMw, async (req: any, res: any) => {
    try {
      const { id, party } = (req.body ?? {}) as { id?: string; party?: Record<string, any> };
      if (!party) {
        res.status(400).json({ error: "party é obrigatório." });
        return;
      }

      const supabase = getAdminClient();
      // owner_id: mesma observação do POST /contracts — o id do login
      // local não é um auth.uid() válido, então não é gravado aqui.
      const row = {
        ...(id ? { id } : {}),
        nome: party.nome,
        cpf_cnpj: party.cpfCnpj || null,
        data: party,
        updated_at: new Date().toISOString(),
      };

      const { data, error } = await supabase
        .from("saved_parties")
        .upsert(row, { onConflict: "id" })
        .select()
        .single();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.status(200).json({
        party: {
          id: data.id,
          nome: data.nome,
          cpfCnpj: data.cpf_cnpj ?? undefined,
          data: data.data,
          criadoEm: data.created_at,
        },
      });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  router.delete("/saved-parties", requireAuthMw, async (req: any, res: any) => {
    try {
      const { id } = (req.query ?? {}) as { id?: string };
      if (!id) {
        res.status(400).json({ error: "id é obrigatório." });
        return;
      }
      const supabase = getAdminClient();
      const { error } = await supabase.from("saved_parties").delete().eq("id", id);
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.status(200).json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  // ----------------------------------------------------------
  // Adaptador de usuários do módulo Contratos:
  // /api/auth/users (GET/POST/PATCH/DELETE) — SOMENTE admin, sobre
  // a MESMA base de usuários do Rumo (localUsersService). É o que o
  // SettingsPanel do módulo chama para gerenciar usuários; as
  // respostas seguem o formato que o módulo espera (is_admin etc.)
  // e NUNCA expõem password_hash.
  // ----------------------------------------------------------
  router.get("/auth/users", requireAuthMw, requireAdminMw, async (_req: any, res: any) => {
    try {
      const rows = await localUsersService.listAll();
      res.status(200).json({ users: rows.map(toPublicUser) });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  router.post("/auth/users", requireAuthMw, requireAdminMw, async (req: any, res: any) => {
    try {
      const { email, password, nome, is_admin, permissions } = (req.body ?? {}) as {
        email?: string;
        password?: string;
        nome?: string;
        is_admin?: boolean;
        permissions?: Record<string, boolean>;
      };

      if (!email || !password) {
        res.status(400).json({ error: "E-mail e senha são obrigatórios." });
        return;
      }
      if (password.length < 6) {
        res.status(400).json({ error: "A senha precisa ter pelo menos 6 caracteres." });
        return;
      }

      const existing = await localUsersService.findByEmail(email.trim());
      if (existing) {
        res.status(409).json({ error: "Já existe um usuário com esse e-mail." });
        return;
      }

      const created = await localUsersService.create({
        id: `lu-${Date.now()}`,
        email: email.trim(),
        password,
        isAdmin: Boolean(is_admin),
      });
      if (nome) {
        await localUsersService.updateProfile(created.id, { nome });
      }
      if (permissions && typeof permissions === "object") {
        await localUsersService.updatePermissions(created.id, permissions);
      }

      const row = (await localUsersService.findById(created.id)) ?? created;
      res.status(201).json({ user: toPublicUser(row) });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  router.delete("/auth/users", requireAuthMw, requireAdminMw, async (req: any, res: any) => {
    try {
      const { id } = (req.query ?? {}) as { id?: string };
      if (!id) {
        res.status(400).json({ error: "id é obrigatório." });
        return;
      }
      if (id === (req.contratosAuth as ContratosAuth).id) {
        res.status(400).json({ error: "Você não pode excluir seu próprio usuário." });
        return;
      }

      await localUsersService.deleteById(id);
      res.status(200).json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  router.patch("/auth/users", requireAuthMw, requireAdminMw, async (req: any, res: any) => {
    try {
      const body = (req.body ?? {}) as {
        id?: string;
        action?: "rename" | "permissions" | "password";
        nome?: string;
        permissions?: Record<string, boolean>;
        newPassword?: string;
      };
      const { id, action } = body;

      if (!id || !action) {
        res.status(400).json({ error: "id e action são obrigatórios." });
        return;
      }

      const target = await localUsersService.findById(id);
      if (!target) {
        res.status(404).json({ error: "Usuário não encontrado." });
        return;
      }

      if (action === "rename") {
        const nome = body.nome?.trim();
        if (!nome) {
          res.status(400).json({ error: "O nome não pode ficar vazio." });
          return;
        }
        await localUsersService.updateProfile(id, {
          ...((target.profile ?? {}) as any),
          nome,
        });
        res.status(200).json({ ok: true });
        return;
      }

      if (action === "permissions") {
        if (!body.permissions || typeof body.permissions !== "object") {
          res.status(400).json({ error: "permissions é obrigatório." });
          return;
        }
        await localUsersService.updatePermissions(id, {
          ...(target.permissions ?? {}),
          ...body.permissions,
        });
        res.status(200).json({ ok: true });
        return;
      }

      if (action === "password") {
        if (!body.newPassword || body.newPassword.length < 6) {
          res.status(400).json({ error: "A senha precisa ter pelo menos 6 caracteres." });
          return;
        }
        await localUsersService.updatePassword(id, body.newPassword);
        res.status(200).json({ ok: true });
        return;
      }

      res.status(400).json({ error: "action inválida." });
    } catch (e: any) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Erro interno." });
    }
  });

  return router;
}

// ============================================================
// GET /assinar/:token — injeção de título/meta tags (og:) com o
// nome do cliente no index.html ANTES de servir, para a prévia do
// link no WhatsApp mostrar o nome em vez do título genérico.
// Porte de api/assinar/[token].ts do repo contratos. Qualquer
// falha (token inválido, Supabase fora, index.html não achado)
// cai para o próximo handler (a SPA normal) — nunca bloqueia a
// página. A assinatura em si continua sendo feita pela página
// SignatureLink via RPCs do Supabase, como na fase 1.
// ============================================================
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function handleAssinarOgPage(req: any, res: any, next?: () => void) {
  const fallback = () => {
    if (typeof next === "function") return next();
    res.status(404).json({ error: "Página não encontrada." });
  };

  const token = typeof req.params?.token === "string" ? req.params.token : "";

  let clienteNome = "";
  let objetoContrato = "";

  try {
    const supabaseUrl = process.env.VITE_SUPABASE_URL as string;
    const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY as string;

    if (supabaseUrl && supabaseKey && token) {
      const supabase = createClient(supabaseUrl, supabaseKey);
      const { data } = await supabase.rpc("get_contract_for_signature_token", {
        p_token: token,
      });

      if (data && !data.erro && data.contrato) {
        const contrato = data.contrato;
        // Exclusividade: cliente = vendedor. Venda: cliente = comprador.
        const isExcl = contrato.tipo === "exclusividade";
        clienteNome = (isExcl ? contrato.vendedor?.nome : contrato.comprador?.nome) || "";

        const imovel = contrato.imovel;
        if (imovel?.nomeEmpreendimento) {
          const partes = [imovel.nomeEmpreendimento];
          if (imovel.numeroLote) partes.push(`Lote ${imovel.numeroLote}`);
          if (imovel.numeroQuadra) partes.push(`Quadra ${imovel.numeroQuadra}`);
          objetoContrato = partes.join(" - ");
        } else if (contrato.bemOutros?.descricao) {
          objetoContrato = contrato.bemOutros.descricao;
        } else if (contrato.objetoDescricao) {
          objetoContrato = contrato.objetoDescricao;
        } else if (contrato.titulo) {
          objetoContrato = contrato.titulo;
        }
      }
    }
  } catch {
    // Segue com o título genérico — não bloqueia o carregamento.
  }

  const title = clienteNome ? `Contrato - ${clienteNome}` : "Assinatura de Contrato";
  const description = clienteNome
    ? objetoContrato
      ? `${clienteNome}, você tem um contrato aguardando revisão e assinatura: ${objetoContrato}.`
      : `${clienteNome}, você tem um contrato aguardando revisão e assinatura.`
    : "Revise e assine seu contrato com segurança.";

  let html: string | null = null;
  for (const candidate of [
    join(process.cwd(), "dist", "public", "index.html"),
    join(process.cwd(), "dist", "index.html"),
  ]) {
    if (existsSync(candidate)) {
      try {
        html = readFileSync(candidate, "utf-8");
        break;
      } catch {
        // tenta o próximo caminho
      }
    }
  }
  if (!html) return fallback();

  html = html.replace(/<title>.*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = html.replace(
    /<meta property="og:title" content=".*?"/,
    `<meta property="og:title" content="${escapeHtml(title)}"`
  );
  html = html.replace(
    /<meta property="og:description" content=".*?"/,
    `<meta property="og:description" content="${escapeHtml(description)}"`
  );
  html = html.replace(
    /<meta name="description" content=".*?"/,
    `<meta name="description" content="${escapeHtml(description)}"`
  );

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.status(200).send(html);
}
