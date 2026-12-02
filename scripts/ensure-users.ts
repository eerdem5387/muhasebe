/**
 * Her dağıtımda okulu, varsayılan gelir planı kalemlerini ve iki sabit hesabı garanti eder.
 * Usage: npx tsx scripts/ensure-users.ts
 *
 * Şifreler kodda tutulmaz (depo herkese açık). Ortam değişkeninden okunur:
 *   DEMO_ADMIN_PASSWORD       → demo@muhasebe.test (süper admin)
 *   LEVENT_MUHASEBE_PASSWORD  → muhasebe@leventokullari.com (muhasebe)
 *
 * - Değişken tanımlıysa hesap yoksa oluşturulur, varsa şifresi bu değere ayarlanır
 *   (şifre değiştirmek için: Vercel'de değeri güncelleyip yeniden dağıtın).
 * - Tanımlı değilse var olan hesabın şifresine dokunulmaz; olmayan hesap oluşturulmaz.
 */
import { PrismaClient, type TenantRole } from "@prisma/client";
import { hashPassword } from "../src/lib/auth";

const prisma = new PrismaClient();
const MIN_PASSWORD_LENGTH = 6;

async function ensureAccount(
  tenantId: string,
  account: { email: string; name: string; isSuperAdmin: boolean; role: TenantRole; envVar: string },
) {
  const password = process.env[account.envVar]?.trim() || null;
  if (password && password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`${account.envVar} en az ${MIN_PASSWORD_LENGTH} karakter olmalı.`);
  }

  const existing = await prisma.user.findUnique({ where: { email: account.email } });
  let userId = existing?.id ?? null;

  if (existing) {
    await prisma.user.update({
      where: { id: existing.id },
      data: {
        name: account.name,
        isSuperAdmin: account.isSuperAdmin,
        ...(password ? { passwordHash: await hashPassword(password) } : {}),
      },
    });
  } else if (password) {
    const created = await prisma.user.create({
      data: {
        email: account.email,
        name: account.name,
        isSuperAdmin: account.isSuperAdmin,
        passwordHash: await hashPassword(password),
      },
    });
    userId = created.id;
  }

  if (!userId) {
    console.log(`- ${account.email}: yok ve ${account.envVar} tanımlı değil, atlandı.`);
    return;
  }

  await prisma.tenantUser.upsert({
    where: { tenantId_userId: { tenantId, userId } },
    update: { role: account.role },
    create: { tenantId, userId, role: account.role },
  });
  const action = !existing ? "oluşturuldu" : password ? "şifresi güncellendi" : "şifresi korundu";
  console.log(`- ${account.email}: ${action}.`);
}

async function main() {
  let tenant = await prisma.tenant.findFirst({ orderBy: { createdAt: "asc" } });
  if (!tenant) {
    tenant = await prisma.tenant.create({ data: { name: "Levent Koleji" } });
  } else if (tenant.name === "Demo Okul" || !tenant.name.trim()) {
    tenant = await prisma.tenant.update({
      where: { id: tenant.id },
      data: { name: "Levent Koleji" },
    });
  }

  await ensureAccount(tenant.id, {
    email: "demo@muhasebe.test",
    name: "Okul Yöneticisi",
    isSuperAdmin: true,
    role: "ADMIN",
    envVar: "DEMO_ADMIN_PASSWORD",
  });
  await ensureAccount(tenant.id, {
    email: "muhasebe@leventokullari.com",
    name: "Levent Muhasebe",
    isSuperAdmin: false,
    role: "ACCOUNTANT",
    envVar: "LEVENT_MUHASEBE_PASSWORD",
  });

  await prisma.incomePlanCategory.createMany({
    data: [
      { tenantId: tenant.id, name: "Öğrenci geliri", requiresStudent: true },
      { tenantId: tenant.id, name: "Kitap geliri", requiresStudent: false },
      { tenantId: tenant.id, name: "Araç servis geliri", requiresStudent: false },
    ],
    skipDuplicates: true,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
