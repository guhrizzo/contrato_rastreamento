This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

### Acesso ao gerador de contratos

Defina `CONTRACT_ACCESS_PASSWORD` com uma senha forte de 16 a 512 caracteres. Use `.env.local` para desenvolvimento e configure a mesma variável como um segredo do servidor na hospedagem. O gerador fica bloqueado quando a senha está ausente ou fora desse intervalo. Alterar a senha invalida as sessões existentes.

### Assinatura remota

- Gere `CONTRACT_SIGNING_SECRET` com pelo menos 32 bytes aleatórios em base64url (43 caracteres) e configure apenas no servidor. Use um segredo diferente da senha interna. A troca invalida códigos ainda abertos e sessões dos clientes.
- Mantenha as credenciais do Firebase Admin e a chave do Resend já usadas pelo portal. Opcionalmente, configure `CONTRACT_SIGNING_FROM_EMAIL` com um remetente verificado no Resend.
- Antes de disponibilizar o recurso, verifique que as regras do Firestore negam leitura e escrita direta a clientes para `/contractSigningInvitations/{document=**}`, inclusive subcoleções de PDF. No simulador, confirme que nenhuma regra mais abrangente concede acesso. O portal usa o Firebase Admin exclusivamente no servidor.
- Complete os dados do cliente e registre a assinatura da Protect em **Assinar**. Na aba **Convites**, gere o link, compartilhe com o cliente e acompanhe o status. O PDF enviado para assinatura deve ter até 3 MB. O convite vence em sete dias. A revogação impede novos acessos pelo cliente. O PDF assinado continua disponível à equipe no histórico.
- Cada cartão do histórico pode ser recolhido. Excluir um convite sem assinatura remove o convite e o PDF original. Ao excluir um convite já assinado, o link é desativado e a Protect continua podendo baixar o PDF assinado em **Arquivados**.
- A página do cliente solicita um código enviado ao e-mail registrado, libera uma sessão de até 20 minutos e permite baixar o PDF final. Nos novos convites gerados pelo editor, a assinatura aparece no campo do contratante e no comprovante ao fim do PDF. Convites antigos sem campo registrado continuam incluindo a assinatura no comprovante.
- Em homologação, teste com e-mails controlados: dois convites distintos, acesso ao PDF sem o código, sessão de um convite no outro, acesso às rotas internas com sessão do cliente, revogação, expiração e duas tentativas simultâneas de assinatura. Verifique também se o PDF baixado pela equipe coincide com o baixado pelo cliente.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
