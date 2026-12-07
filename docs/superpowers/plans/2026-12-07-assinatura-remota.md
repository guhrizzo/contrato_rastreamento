# Assinatura remota de contratos

**Objetivo.** A Protect gera, acompanha e revoga convites. O cliente confirma o e-mail, revisa uma cópia do contrato, assina na tela e baixa o PDF assinado.

**Arquitetura.** O Firestore armazena cada convite e a versão imutável do PDF em blocos. O Resend envia apenas o código ao destinatário registrado pela equipe. A sessão pública tem chave, cookie, escopo, permissões e validade próprios. A assinatura é anexada ao PDF pelo servidor e finalizada em transação.

- [x] Testar a vinculação do código e da sessão ao convite e a validade da sessão.
- [x] Implementar persistência, limite de tentativas, endpoints privados e públicos e geração do PDF final.
- [x] Integrar criação, listagem, revogação e download no gerador interno.
- [x] Integrar confirmação por e-mail, leitura, assinatura e download na página pública.
- [x] Verificar a recusa do cookie público nas APIs internas e testar a montagem do PDF com dados de exemplo.
- [x] Verificar as regras ativas do Firestore, a entrega de um e-mail de teste e o segredo no ambiente de produção.
- [x] Homologar com convites fictícios a sessão isolada, o aceite, a assinatura concorrente, a revogação e a correspondência entre os PDFs baixados pelo cliente e pela equipe.
