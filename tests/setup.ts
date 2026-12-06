// Preparação comum dos testes unitários (vitest). Fixa o fuso para os testes de data não
// dependerem da máquina (spec 11.2 e 22.1: relógio e fuso injetados, nunca a hora real).
process.env.TZ = "America/Sao_Paulo";
