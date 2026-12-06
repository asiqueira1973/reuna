# Pagamentos, concorrentes e lei

**Fora do escopo atual** (só eventos gratuitos). Guardado para uma fase futura.

Leitura em 06/12/2026. Sem conta nem sandbox testados. [B] = visto só em trecho de busca. Os pontos legais precisam de advogado e contador.

## Concorrentes
- **Sympla:** gratuito sem taxa; pago 10% (mínimo de R$ 3,99 até R$ 39,90) mais 2 a 2,5% de processamento. As páginas se contradizem sobre quem paga o processamento. Repasse no 3º dia útil após o evento. https://produtores.sympla.com.br/quanto-custa/
- **Even3:** gratuito sem taxa (há taxa de certificado); pago 10%. https://platform.even3.com/?p=9253
- **Luma:** 5% no plano gratuito, 0% no Plus, mais Stripe. https://luma.com/pricing?locale=pt

## Recebimento
- **Mercado Pago, split 1:1 (recomendado):** OAuth para a conta do organizador, CPF aceito [B], Pix 0,99%, cartão cerca de 2,95% a 4,98% conforme o prazo, checkout hospedado, `marketplace_fee` por venda. Conta do vendedor no nível 6 de verificação; token de 180 dias. Reembolso sai proporcionalmente dos dois; sem saldo do vendedor, o reembolso total falha. **Quem arca com chargeback no split 1:1 não foi confirmado: obter por escrito antes de construir.**
- **Stripe Connect (alternativa):** Pix 1,19%, cartão 3,99% + R$ 0,39; reembolsos e disputas debitam o organizador. Pix precisa ser habilitado em cada conta; uma tabela da Stripe diz "Invite only" para o Brasil.
- **Asaas:** a conta principal garante as subcontas [B]; pouco adequado. **Pagar.me:** link hospedado sem Pix.

Fontes: https://www.mercadopago.com.br/developers/pt/docs/split-payments/split-1-1/integration-configuration/integrate-marketplace · https://www.mercadopago.com.br/developers/pt/docs/split-payments/prerequisites · https://www.mercadopago.com.br/ferramentas-para-vender/check-out · https://docs.stripe.com/payments/pix · https://docs.stripe.com/connect/charges · https://stripe.com/br/pricing

## Lei
- **Decreto 13.108/2026** (venda de ingressos): preço total com taxas desde o primeiro contato, canal fácil de cancelamento, transferência gratuita, reembolso integral com taxas se o evento for cancelado ou muito alterado, medidas contra robôs, registros por dois anos. Nenhuma isenção para evento pequeno foi encontrada, só proporcionalidade. **A medida contra robôs pode afetar a compra por agente: avaliar.** https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/decreto/d13108.htm
- **Arrependimento em 7 dias** (CDC art. 49): devolve tudo. Não presumir corte de 48 horas. https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm
- **Meia-entrada:** 40% dos ingressos (Lei 12.933/2013, Decreto 8.537/2015); idosos têm ao menos 50% por lei separada.
- **Taxa de serviço:** permitida pelo STJ se o total for informado antes, com a taxa destacada [B].
- **Nota fiscal:** inferência, não confirmada: a plataforma emite sobre a própria taxa e o organizador cuida do ingresso.
- **Risco principal:** o Pix pode chegar ao organizador antes do evento. Um reembolso pode achar a conta vazia e o comprador procurar a plataforma.
