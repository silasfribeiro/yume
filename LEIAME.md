# Yume · Controle de estoque

App de estoque e vendas da Yume (produtos, Box Liberdade, eventos de artist alley).

Não há servidor nem banco online: os dados ficam no próprio aparelho (IndexedDB) e são
sincronizados pelo Google Drive de quem criou a equipe. Funciona no Android (app instalado)
e no iPhone (Safari › Adicionar à Tela de Início), também sem internet.

- **Site:** GitHub Pages (este repositório)
- `localdb.js`: banco no aparelho (mesmas regras do antigo banco: estoque, vendas, eventos)
- `drive.js`: login Google, sincronização, convites e backup mensal no Drive
- `migrar.js`: copia os dados do sistema antigo (Supabase) uma única vez
- `config.js`: nome da marca e chaves públicas do Google (e do Supabase, só para a migração)

**Equipe:** Configurações › Google Drive e equipe › Convidar. A pessoa convidada entra como
Administrador, com os mesmos dados, usando a própria conta Google.
**Backup:** automático, uma cópia por mês na pasta “Yume · backups” do Drive de cada pessoa.
Também dá para baixar e restaurar um arquivo em Configurações.

**Google Cloud** (já configurado uma vez): ID do cliente OAuth do tipo Web com as origens
`https://silasfribeiro.github.io` (redirecionamento `https://silasfribeiro.github.io/yume/`); chave de API restrita ao site;
Google Drive API e Google Picker API ativadas.

Arquivos do sistema antigo (podem ser apagados depois da migração): `schema.sql`,
`notificacoes.sql`, `.github/workflows/manter-ativo.yml`.
