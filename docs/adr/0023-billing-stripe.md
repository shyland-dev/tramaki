# 0023 — Gateway de pagamento do billing: Stripe

- **Status:** aceito (decisão do Eduardo em 15/12/2026)
- **Data:** 15/12/2026

## Contexto

A cloud do Tramaki (SaaS, Fase 3) vai cobrar assinatura por workspace. O gateway precisa atender estes requisitos:

- assinatura recorrente, com troca de plano e cancelamento;
- cartão nacional e internacional, porque a landing é em pt-BR e inglês e o público não é só brasileiro;
- Pix para clientes no Brasil;
- webhooks confiáveis;
- SDK em TypeScript.

Opções avaliadas:

- **Stripe:**
  - Vantagens: Stripe Billing (assinaturas, troca de plano, faturas), Checkout e portal do cliente prontos, cartão no mundo todo e Pix no Brasil, além da API e do SDK mais maduros.
  - Desvantagem: taxa maior no cartão nacional.
- **Asaas:**
  - Vantagens: brasileiro, com Pix, boleto e assinaturas a taxas baixas.
  - Desvantagem: fraco para clientes de fora do Brasil.
- **Mercado Pago:**
  - Vantagem: muito conhecido no Brasil.
  - Desvantagem: API de assinaturas menos madura e pouco uso fora da América Latina.

## Decisão

- **Stripe** é o gateway do billing da cloud.
- O checkout e a gestão da assinatura usam as páginas hospedadas pelo Stripe (Checkout e Customer Portal). O Tramaki nunca vê nem guarda dados de cartão.
- O estado da assinatura chega por webhook assinado e fica no Postgres. O plano define os limites do workspace.
- O billing só existe com `DEPLOY_MODE=cloud`. O self-host continua sem cobrança e sem dependência do Stripe.
- As chaves (secret key e webhook secret) vêm só de variáveis de ambiente, documentadas no `.env.example` quando o billing for implementado.

## Consequências

- **Taxas:** pagamos a taxa do Stripe em troca de assinatura, portal e cobrança internacional prontos.
- **PCI:** a conformidade fica com o Stripe, porque o cartão nunca passa pelo Tramaki.
- **Código:** o billing fica isolado num módulo `billing` do server, para trocar de gateway no futuro sem mexer no resto.
- **Planos:** os planos e limites ainda precisam ser definidos antes da implementação, junto com o `DEPLOY_MODE=cloud`.
