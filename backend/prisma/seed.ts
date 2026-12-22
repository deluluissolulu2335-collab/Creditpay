import 'dotenv/config';
import {
  LedgerAccountType,
  MarketplaceIntegrationStatus,
  PaymentMethodType,
  PrismaClient,
  RoleName,
  UserStatus,
  VerificationStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

async function main() {
  const isDemo = process.env.DEMO_MODE !== 'false';
  console.log(`Seeding CREDÉ database (DEMO_MODE=${isDemo})...`);

  // 1. Core double-entry ledger accounts
  const ledgerAccounts = [
    { code: 'ASSET_PAYMENT_CLEARING', name: 'Payment Provider Clearing', type: LedgerAccountType.ASSET },
    { code: 'ASSET_PLATFORM_CASH', name: 'Platform Cash / Settlement', type: LedgerAccountType.ASSET },
    { code: 'LIABILITY_MERCHANT_PAYABLE', name: 'Merchant / Marketplace Payable', type: LedgerAccountType.LIABILITY },
    { code: 'LIABILITY_REWARDS_PENDING', name: 'Rewards Pending Liability', type: LedgerAccountType.LIABILITY },
    { code: 'LIABILITY_REWARDS_PAYABLE', name: 'Rewards Payable Liability', type: LedgerAccountType.LIABILITY },
    { code: 'LIABILITY_REFUNDS_PAYABLE', name: 'Customer Refunds Payable', type: LedgerAccountType.LIABILITY },
    { code: 'REVENUE_PLATFORM_FEES', name: 'Platform Fee Revenue', type: LedgerAccountType.REVENUE },
    { code: 'REVENUE_REWARD_SHARE', name: 'Platform Reward Allocation', type: LedgerAccountType.REVENUE },
    { code: 'EXPENSE_REWARDS_PROMO', name: 'Promotional Reward Expense', type: LedgerAccountType.EXPENSE },
  ];

  for (const acc of ledgerAccounts) {
    await prisma.ledgerAccount.upsert({
      where: { code: acc.code },
      update: {},
      create: { ...acc, currency: 'INR' },
    });
  }

  // 2. Payment providers (Simulated provider strictly in Demo Mode)
  const simulatedProvider = await prisma.paymentProvider.upsert({
    where: { code: 'simulated' },
    update: { name: 'CREDÉ Simulated Sandbox Provider', enabled: isDemo, isDemo: true },
    create: {
      code: 'simulated',
      name: 'CREDÉ Simulated Sandbox Provider',
      enabled: isDemo,
      isDemo: true,
      config: { notice: 'Demonstration only — never processes real funds or card data.' },
    },
  });

  // 3. All 9 Indian shopping platforms — honest integration status!
  // Appearance does NOT imply partnership, endorsement, or live retailer API integration.
  const marketplaces = [
    {
      slug: 'amazon',
      name: 'Amazon',
      description: 'Everyday essentials, electronics, books, and home upgrades on Amazon.in.',
      logoRef: 'https://cdn.simpleicons.org/amazon/111111',
      browseUrl: 'https://www.amazon.in',
      integrationStatus: isDemo ? MarketplaceIntegrationStatus.SIMULATED : MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: isDemo ? ['EXTERNAL_LINK', 'BROWSE_DEMO_CATALOG', 'SIMULATED_CHECKOUT'] : ['EXTERNAL_LINK'],
      checkoutAvailable: isDemo,
      isDemo,
    },
    {
      slug: 'flipkart',
      name: 'Flipkart',
      description: 'Smartphones, appliances, electronics, fashion, and more on Flipkart.',
      logoRef: 'https://cdn.simpleicons.org/flipkart/2874F0',
      browseUrl: 'https://www.flipkart.com',
      integrationStatus: isDemo ? MarketplaceIntegrationStatus.SIMULATED : MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: isDemo ? ['EXTERNAL_LINK', 'BROWSE_DEMO_CATALOG', 'SIMULATED_CHECKOUT'] : ['EXTERNAL_LINK'],
      checkoutAvailable: isDemo,
      isDemo,
    },
    {
      slug: 'myntra',
      name: 'Myntra',
      description: 'Curated fashion, footwear, beauty, and lifestyle brands on Myntra.',
      logoRef: 'https://cdn.simpleicons.org/myntra/FF3F6C',
      browseUrl: 'https://www.myntra.com',
      integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: ['EXTERNAL_LINK'],
      checkoutAvailable: false,
      isDemo,
    },
    {
      slug: 'ajio',
      name: 'Ajio',
      description: 'Contemporary apparel, sneakers, and curated fashion labels on Ajio.',
      logoRef: 'https://cdn.simpleicons.org/relianceindustries/2C4152',
      browseUrl: 'https://www.ajio.com',
      integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: ['EXTERNAL_LINK'],
      checkoutAvailable: false,
      isDemo,
    },
    {
      slug: 'meesho',
      name: 'Meesho',
      description: 'Value-led finds across home, fashion, kitchen, and everyday categories.',
      logoRef: 'https://cdn.simpleicons.org/meesho/EA4C89',
      browseUrl: 'https://www.meesho.com',
      integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: ['EXTERNAL_LINK'],
      checkoutAvailable: false,
      isDemo,
    },
    {
      slug: 'nykaa',
      name: 'Nykaa',
      description: 'Beauty, skincare, personal care, and wellness essentials on Nykaa.',
      logoRef: 'https://cdn.simpleicons.org/nykaa/FC2779',
      browseUrl: 'https://www.nykaa.com',
      integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: ['EXTERNAL_LINK'],
      checkoutAvailable: false,
      isDemo,
    },
    {
      slug: 'tata-cliq',
      name: 'Tata CLiQ',
      description: 'Electronics, luxury watches, apparel, and lifestyle brands on Tata CLiQ.',
      logoRef: 'https://cdn.simpleicons.org/tata/1E2A78',
      browseUrl: 'https://www.tatacliq.com',
      integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: ['EXTERNAL_LINK'],
      checkoutAvailable: false,
      isDemo,
    },
    {
      slug: 'croma',
      name: 'Croma',
      description: 'Laptops, TVs, audio gear, smartphones, and appliances from Croma.',
      logoRef: 'https://cdn.simpleicons.org/croma/00E9BF',
      browseUrl: 'https://www.croma.com',
      integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: ['EXTERNAL_LINK'],
      checkoutAvailable: false,
      isDemo,
    },
    {
      slug: 'reliance-digital',
      name: 'Reliance Digital',
      description: 'Personal tech, home entertainment, and smart appliances at Reliance Digital.',
      logoRef: 'https://cdn.simpleicons.org/relianceindustries/003399',
      browseUrl: 'https://www.reliancedigital.in',
      integrationStatus: MarketplaceIntegrationStatus.NOT_CONNECTED,
      supportedFeatures: ['EXTERNAL_LINK'],
      checkoutAvailable: false,
      isDemo,
    },
  ];

  for (const mp of marketplaces) {
    const saved = await prisma.marketplace.upsert({
      where: { slug: mp.slug },
      update: {
        description: mp.description,
        browseUrl: mp.browseUrl,
        supportedFeatures: mp.supportedFeatures,
      },
      create: mp,
    });

    await prisma.marketplaceIntegration.upsert({
      where: { marketplaceId_version: { marketplaceId: saved.id, version: '1.0.0' } },
      update: {},
      create: {
        marketplaceId: saved.id,
        version: '1.0.0',
        integrationType: isDemo && mp.checkoutAvailable ? 'SIMULATED_SANDBOX' : 'EXTERNAL_LINK_ONLY',
        status: mp.integrationStatus,
        lastHealthCheckAt: new Date(),
        lastHealthStatus: mp.checkoutAvailable ? 'SIMULATED_OK' : 'EXTERNAL_LINK_ONLY',
      },
    });

    if (isDemo && (mp.slug === 'amazon' || mp.slug === 'flipkart')) {
      const sampleProducts =
        mp.slug === 'amazon'
          ? [
              { externalId: 'AMZ-DEMO-101', title: 'Studio ANC Wireless Headphones (Demo)', category: 'Electronics', priceMinor: 2499000n, description: 'Illustrative demo catalog item.' },
              { externalId: 'AMZ-DEMO-102', title: 'Paperwhite E-Reader Tablet (Demo)', category: 'Electronics', priceMinor: 1149900n, description: 'Illustrative demo catalog item.' },
              { externalId: 'AMZ-DEMO-103', title: 'Essential Home Bundle (Demo)', category: 'Home', priceMinor: 1000000n, description: '₹10,000 demo bundle for reward split testing.' },
            ]
          : [
              { externalId: 'FLK-DEMO-201', title: 'Smart Air Purifier (Demo)', category: 'Home Appliances', priceMinor: 1249900n, description: 'Illustrative demo catalog item.' },
              { externalId: 'FLK-DEMO-202', title: '4K UHD Smart TV (Demo)', category: 'Electronics', priceMinor: 3499900n, description: 'Illustrative demo catalog item.' },
            ];

      for (const product of sampleProducts) {
        await prisma.marketplaceProductReference.upsert({
          where: { marketplaceId_externalId: { marketplaceId: saved.id, externalId: product.externalId } },
          update: {},
          create: {
            marketplaceId: saved.id,
            ...product,
            currency: 'INR',
            productUrl: mp.browseUrl,
            isDemo: true,
          },
        });
      }
    }
  }

  // 4. Default illustrative reward campaign (0.5% total = 0.2% platform + 0.3% participant)
  await prisma.rewardCampaign.upsert({
    where: { code: 'DEMO_STANDARD_05' },
    update: {},
    create: {
      code: 'DEMO_STANDARD_05',
      name: 'Illustrative Standard Rewards Programme',
      description: 'Demonstration rates only: 0.5% total (0.2% platform, 0.3% eligible participant).',
      active: true,
      totalBps: 50,
      platformBps: 20,
      participantBps: 30,
      currency: 'INR',
      startsAt: new Date('2026-01-01T00:00:00.000Z'),
      isDemo: true,
    },
  });

  // 5. System configuration defaults
  await prisma.systemConfiguration.upsert({
    where: { key: 'risk.thresholds' },
    update: {},
    create: {
      key: 'risk.thresholds',
      value: { low: 25, medium: 50, high: 75, autoFlagScore: 70, maxTxnPerHour: 10 },
      description: 'Configurable risk scoring thresholds for manual review alerts.',
    },
  });

  // 6. Demo users (strictly when DEMO_MODE is enabled)
  if (isDemo) {
    const demoPasswordHash = await argon2.hash('CredeDemo#2026', { type: argon2.argon2id });

    const customer = await prisma.user.upsert({
      where: { email: 'demo.customer@crede.example' },
      update: {},
      create: {
        email: 'demo.customer@crede.example',
        passwordHash: demoPasswordHash,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        isDemo: true,
        profile: {
          create: {
            firstName: 'Rohan',
            lastName: 'Mishra',
            phone: '+91-9000000001',
          },
        },
        roles: {
          create: [{ role: RoleName.CUSTOMER }, { role: RoleName.REWARDS_PARTICIPANT }],
        },
        privacySetting: { create: {} },
        rewardAccount: {
          create: {
            currency: 'INR',
            pendingMinor: 6500n,
            approvedMinor: 0n,
            payableMinor: 3000n,
            paidMinor: 0n,
            isDemo: true,
          },
        },
        identityVerifications: {
          create: {
            level: 'DEMO_BASIC',
            status: VerificationStatus.VERIFIED,
            providerRef: 'demo_kyc_customer_001',
            reviewedAt: new Date(),
            isDemo: true,
          },
        },
      },
    });

    await prisma.paymentMethodReference.upsert({
      where: {
        providerId_providerMethodRef: {
          providerId: simulatedProvider.id,
          providerMethodRef: 'tok_demo_visa_4821',
        },
      },
      update: {},
      create: {
        userId: customer.id,
        providerId: simulatedProvider.id,
        providerMethodRef: 'tok_demo_visa_4821',
        type: PaymentMethodType.CARD_TOKEN,
        brand: 'VISA',
        last4: '4821',
        expiryMonth: 9,
        expiryYear: 2029,
        holderLabel: 'Demo Tokenized Method',
        isDefault: true,
        isDemo: true,
      },
    });

    await prisma.user.upsert({
      where: { email: 'demo.admin@crede.example' },
      update: {},
      create: {
        email: 'demo.admin@crede.example',
        passwordHash: demoPasswordHash,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        isDemo: true,
        profile: {
          create: {
            firstName: 'Meera',
            lastName: 'Admin',
          },
        },
        roles: {
          create: [{ role: RoleName.ADMIN }],
        },
        privacySetting: { create: {} },
        rewardAccount: { create: { currency: 'INR', isDemo: true } },
      },
    });
  }

  console.log('CREDÉ seed completed cleanly (9 platforms, ledger accounts, demo accounts).');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
