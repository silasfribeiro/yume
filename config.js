// Configuração do Yume. Tudo aqui é público (feito para ficar no site).
window.APP_CONFIG = {
  // Nome da marca mostrado no app (troque aqui se a marca mudar)
  BRAND: "Yume",

  // Login com Google e Google Drive (Google Cloud Console › APIs e serviços › Credenciais)
  //   GOOGLE_CLIENT_ID: ID do cliente OAuth do tipo "Aplicativo da Web"
  //   GOOGLE_API_KEY:   chave de API (restrita a este site e à Google Picker API)
  //   GOOGLE_APP_ID:    número do projeto (Painel do projeto › Número do projeto)
  GOOGLE_CLIENT_ID: "869311169046-ssv4v1sc66mek78ume02emth3q52f2j1.apps.googleusercontent.com",
  GOOGLE_API_KEY: "AIzaSyC9MeoW4D5TR-CyZRPuZc6aytsCm-nFdjE",
  GOOGLE_APP_ID: "869311169046",

  // Sistema antigo (Supabase): usado só para copiar os dados para o novo formato.
  // Depois que todos tiverem migrado, pode apagar estas duas linhas.
  SUPABASE_URL: "https://tmbsnpjlhmnfsmbnywrt.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_chFXVXk9xHav74TbMnMsxg_mdSXEiAS",
};
