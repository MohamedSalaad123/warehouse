import { Router } from 'express';
import { db } from '../db/adapter.ts';
import {
  AuthenticatedRequest,
  canAccessWarehouse,
  hasGlobalWarehouseAccess,
  idempotencyGuard,
  requireAuth,
  requirePermission,
} from '../middleware/auth.ts';
import {
  confirmStockInTransaction,
  confirmStockOutTransaction,
  createStockInBatch,
  createStockOutBatch,
  updateStockInTransaction,
  updateStockOutTransaction,
} from '../services/inventoryService.ts';

export const stockInRouter = Router();
stockInRouter.use(requireAuth);

async function enrichTransactions(list: any[], includeCost: boolean) {
  const [warehouses, products, suppliers, users] = await Promise.all([
    db.find('warehouses', {}),
    db.find('products', {}),
    db.find('suppliers', {}),
    db.find('users', {}),
  ]);
  const whMap = new Map(warehouses.map((w) => [String(w._id), w.name]));
  const prodMap = new Map(products.map((p) => [String(p._id), p]));
  const supMap = new Map(suppliers.map((s) => [String(s._id), s.companyName || s.name]));
  const userMap = new Map(users.map((u) => [String(u._id), u.fullName]));

  return list.map((t) => {
    const prod = prodMap.get(String(t.productId));
    return {
      ...t,
      warehouseName: whMap.get(String(t.warehouseId)) || 'Unknown',
      productName: prod?.name || 'Unknown',
      productSku: prod?.sku || '',
      supplierName: t.supplierId ? supMap.get(String(t.supplierId)) || '' : '',
      performedByName: userMap.get(String(t.performedByUserId)) || '',
      confirmedByName: t.confirmedByUserId ? userMap.get(String(t.confirmedByUserId)) || '' : '',
      unitPrice: includeCost ? t.unitPrice : null,
      totalAmount: includeCost ? t.totalAmount : null,
    };
  });
}

stockInRouter.get('/', async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const warehouseId = String(req.query.warehouseId || '');
    const status = String(req.query.status || '');
    const search = String(req.query.search || '').trim().toLowerCase();

    const query: Record<string, any> = { movementType: 'STOCK_IN' };
    if (!hasGlobalWarehouseAccess(user)) {
      query.warehouseId = user.assignedWarehouseId || '__none__';
    } else if (warehouseId && warehouseId !== 'ALL') {
      query.warehouseId = warehouseId;
    }
    if (status && status !== 'ALL') {
      query.status = status;
    }

    const raw = await db.find('stockTransactions', query, { sort: { createdAt: -1 } });
    let enriched = await enrichTransactions(raw, user.permissions.viewValuation);

    if (search) {
      enriched = enriched.filter(
        (t) =>
          t.transactionNumber.toLowerCase().includes(search) ||
          t.productName.toLowerCase().includes(search) ||
          t.productSku.toLowerCase().includes(search) ||
          (t.invoiceNumber || '').toLowerCase().includes(search) ||
          (t.supplierName || '').toLowerCase().includes(search)
      );
    }

    res.json({ data: enriched });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch Stock In transactions' });
  }
});

stockInRouter.post('/', requirePermission('stockIn'), idempotencyGuard, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const {
      warehouseId,
      productId,
      quantity,
      unit,
      purchasePrice,
      supplierId,
      invoiceNumber,
      notes,
      attachmentName,
      confirmImmediately,
      items,
    } = req.body;

    if (typeof warehouseId !== 'string' || !warehouseId.trim()) {
      res.status(400).json({ error: 'Warehouse is required' });
      return;
    }
    if (!canAccessWarehouse(user, warehouseId)) {
      res.status(403).json({ error: 'Unauthorized warehouse access' });
      return;
    }

    if (Array.isArray(items)) {
      const created = await createStockInBatch(
        {
          warehouseId,
          supplierId: typeof supplierId === 'string' ? supplierId : null,
          invoiceNumber,
          notes,
          attachmentName,
          confirmImmediately: confirmImmediately === true,
          items,
        },
        user,
        req.ip
      );
      res.status(201).json({ data: created, count: created.length });
      return;
    }

    if (typeof productId !== 'string' || !productId.trim() || !quantity || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Warehouse, product, and positive quantity are required' });
      return;
    }

    const [created] = await createStockInBatch(
      {
        warehouseId,
        supplierId: typeof supplierId === 'string' ? supplierId : null,
        invoiceNumber,
        notes,
        attachmentName,
        confirmImmediately: confirmImmediately === true,
        items: [{ productId, quantity: Number(quantity), purchasePrice, unit }],
      },
      user,
      req.ip
    );

    res.status(201).json({ data: created });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to create Stock In' });
  }
});

stockInRouter.put('/:id', requirePermission('stockIn'), async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const id = String(req.params.id);
    const existing = await db.findById('stockTransactions', id);
    if (!existing || existing.movementType !== 'STOCK_IN') {
      res.status(404).json({ error: 'Stock In transaction not found' });
      return;
    }
    if (!canAccessWarehouse(user, existing.warehouseId)) {
      res.status(403).json({ error: 'Unauthorized warehouse access' });
      return;
    }
    if (req.body.warehouseId && !canAccessWarehouse(user, req.body.warehouseId)) {
      res.status(403).json({ error: 'Unauthorized target warehouse access' });
      return;
    }

    const updated = await updateStockInTransaction(id, req.body, user, req.ip);
    res.json({ data: updated });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to update Stock In transaction' });
  }
});

stockInRouter.post('/:id/confirm', requirePermission('stockIn'), idempotencyGuard, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const id = String(req.params.id);
    const existing = await db.findById('stockTransactions', id);
    if (!existing) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    if (!canAccessWarehouse(user, existing.warehouseId)) {
      res.status(403).json({ error: 'Unauthorized warehouse access' });
      return;
    }

    const confirmed = await confirmStockInTransaction(id, user, req.ip);
    res.json({ data: confirmed });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to confirm Stock In' });
  }
});

// Stock Out Router
export const stockOutRouter = Router();
stockOutRouter.use(requireAuth);

stockOutRouter.get('/', async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const warehouseId = String(req.query.warehouseId || '');
    const status = String(req.query.status || '');
    const search = String(req.query.search || '').trim().toLowerCase();

    const query: Record<string, any> = { movementType: 'STOCK_OUT' };
    if (!hasGlobalWarehouseAccess(user)) {
      query.warehouseId = user.assignedWarehouseId || '__none__';
    } else if (warehouseId && warehouseId !== 'ALL') {
      query.warehouseId = warehouseId;
    }
    if (status && status !== 'ALL') {
      query.status = status;
    }

    const raw = await db.find('stockTransactions', query, { sort: { createdAt: -1 } });
    let enriched = await enrichTransactions(raw, user.permissions.viewValuation);

    if (search) {
      enriched = enriched.filter(
        (t) =>
          t.transactionNumber.toLowerCase().includes(search) ||
          t.productName.toLowerCase().includes(search) ||
          t.productSku.toLowerCase().includes(search) ||
          (t.destinationCustomer || '').toLowerCase().includes(search) ||
          (t.referenceNumber || '').toLowerCase().includes(search)
      );
    }

    res.json({ data: enriched });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch Stock Out transactions' });
  }
});

stockOutRouter.post('/', requirePermission('stockOut'), idempotencyGuard, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const {
      warehouseId,
      productId,
      quantity,
      destinationCustomer,
      referenceNumber,
      reason,
      notes,
      confirmImmediately,
      items,
    } = req.body;

    if (typeof warehouseId !== 'string' || !warehouseId.trim()) {
      res.status(400).json({ error: 'Warehouse is required' });
      return;
    }
    if (!canAccessWarehouse(user, warehouseId)) {
      res.status(403).json({ error: 'Unauthorized warehouse access' });
      return;
    }

    if (Array.isArray(items)) {
      const created = await createStockOutBatch(
        {
          warehouseId,
          destinationCustomer,
          referenceNumber,
          reason,
          notes,
          confirmImmediately: confirmImmediately === true,
          items,
        },
        user,
        req.ip
      );
      res.status(201).json({ data: created, count: created.length });
      return;
    }

    if (typeof productId !== 'string' || !productId.trim() || !quantity || Number(quantity) <= 0) {
      res.status(400).json({ error: 'Warehouse, product, and positive requested quantity are required' });
      return;
    }

    const [created] = await createStockOutBatch(
      {
        warehouseId,
        destinationCustomer,
        referenceNumber,
        reason,
        notes,
        confirmImmediately: confirmImmediately === true,
        items: [{ productId, quantity: Number(quantity) }],
      },
      user,
      req.ip
    );

    res.status(201).json({ data: created });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to create Stock Out' });
  }
});

stockOutRouter.put('/:id', requirePermission('stockOut'), async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const id = String(req.params.id);
    const existing = await db.findById('stockTransactions', id);
    if (!existing || existing.movementType !== 'STOCK_OUT') {
      res.status(404).json({ error: 'Stock Out transaction not found' });
      return;
    }
    if (!canAccessWarehouse(user, existing.warehouseId)) {
      res.status(403).json({ error: 'Unauthorized warehouse access' });
      return;
    }
    if (req.body.warehouseId && !canAccessWarehouse(user, req.body.warehouseId)) {
      res.status(403).json({ error: 'Unauthorized target warehouse access' });
      return;
    }

    const updated = await updateStockOutTransaction(id, req.body, user, req.ip);
    res.json({ data: updated });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to update Stock Out transaction' });
  }
});

stockOutRouter.post('/:id/confirm', requirePermission('stockOut'), idempotencyGuard, async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const id = String(req.params.id);
    const existing = await db.findById('stockTransactions', id);
    if (!existing) {
      res.status(404).json({ error: 'Transaction not found' });
      return;
    }
    if (!canAccessWarehouse(user, existing.warehouseId)) {
      res.status(403).json({ error: 'Unauthorized warehouse access' });
      return;
    }

    const confirmed = await confirmStockOutTransaction(id, user, req.ip);
    res.json({ data: confirmed });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Failed to confirm Stock Out' });
  }
});

// Permanent Stock Ledger Router
export const ledgerRouter = Router();
ledgerRouter.use(requireAuth);

ledgerRouter.get('/', async (req: AuthenticatedRequest, res) => {
  try {
    const user = req.user!;
    const warehouseId = String(req.query.warehouseId || '');
    const productId = String(req.query.productId || '');
    const movementType = String(req.query.movementType || '');

    const query: Record<string, any> = { status: 'CONFIRMED' };
    if (!hasGlobalWarehouseAccess(user)) {
      query.warehouseId = user.assignedWarehouseId || '__none__';
    } else if (warehouseId && warehouseId !== 'ALL') {
      query.warehouseId = warehouseId;
    }
    if (productId && productId !== 'ALL') {
      query.productId = productId;
    }
    if (movementType && movementType !== 'ALL') {
      query.movementType = movementType;
    }

    const raw = await db.find('stockTransactions', query, { sort: { transactionDate: -1 }, limit: 250 });
    const enriched = await enrichTransactions(raw, user.permissions.viewValuation);
    res.json({ data: enriched });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to fetch stock ledger' });
  }
});
