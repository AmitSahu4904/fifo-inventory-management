import { productIdParamSchema } from '../schemas/query.schema.js';
import {
  getProductStockDetails,
  listProductsWithStock,
} from '../services/dashboard.service.js';
import { asyncHandler, parseWithSchema } from '../utils/httpError.js';

export const getProducts = asyncHandler(async (_req, res) => {
  const products = await listProductsWithStock();
  res.status(200).json({ products });
});

export const getProductStock = asyncHandler(async (req, res) => {
  const { id } = parseWithSchema(productIdParamSchema, req.params);
  const details = await getProductStockDetails(id);
  res.status(200).json(details);
});
