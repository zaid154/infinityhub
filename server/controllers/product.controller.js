import slugify from 'slugify';
import Product from '../models/Product.js';
import Category from '../models/Category.js';
import { appCache, buildCacheKey, invalidateCatalogCaches } from '../utils/cache.js';
import {
  cleanupOrphanedProductMedia,
  extractCloudinaryPublicId,
  inferResourceType,
  isCloudinaryUrl,
  normalizePublicId
} from '../utils/cloudinaryMedia.js';
import { logAdminAction } from '../utils/auditLogger.js';
import {
  escapeRegex,
  isSafeHttpUrl,
  isValidObjectId,
  parsePagination,
  pickAllowedFields,
  sanitizePlainRecord,
  sanitizeString
} from '../middleware/validate.js';

const VALID_CONDITIONS = new Set(['brand_new', 'open_box', 'grade_a_plus', 'grade_a', 'grade_b', 'for_parts']);
const VALID_AVAILABILITY = new Set(['sale', 'rent', 'both']);
const VALID_GST_RATES = new Set([0, 5, 12, 18, 28]);
const ALLOWED_PRODUCT_UPDATE_FIELDS = [
  'title',
  'description',
  'brand',
  'model',
  'category',
  'condition',
  'available_for',
  'is_active',
  'sale_price',
  'rental_price_monthly',
  'stock_quantity',
  'sale_stock',
  'rental_stock',
  'images',
  'media_layout',
  'specs',
  'gst_rate',
  'is_featured',
  'is_hot_deal'
];

/**
 * Normalizes product media entries (accepting strings or { url, public_id, resource_type } objects)
 * while validating URL safety and preserving Cloudinary metadata needed for cascade deletion.
 */
const sanitizeImages = (images) => {
  if (!Array.isArray(images)) return [];
  const normalized = [];

  for (const item of images) {
    const rawUrl = typeof item === 'string' ? item : item?.url;
    if (typeof rawUrl !== 'string') continue;

    const url = rawUrl.trim();
    if (!isSafeHttpUrl(url, { allowEmpty: false, allowRelative: true })) continue;

    const providedPid = typeof item === 'object' && item !== null ? normalizePublicId(item.public_id) : '';
    const public_id = providedPid || (isCloudinaryUrl(url) ? extractCloudinaryPublicId(url) : '');
    const resource_type = inferResourceType(typeof item === 'object' && item !== null ? { ...item, url } : url);

    const entry = { url, public_id, resource_type };
    if (typeof item === 'object' && item !== null) {
      if (typeof item.format === 'string' && item.format.trim()) entry.format = item.format.trim().slice(0, 20);
      if (typeof item.codec === 'string' && item.codec.trim()) entry.codec = item.codec.trim().slice(0, 30);
      if (typeof item.has_audio === 'boolean') entry.has_audio = item.has_audio;
      for (const numField of ['width', 'height', 'duration_sec', 'original_bytes', 'optimized_bytes', 'compression_ratio_pct']) {
        const val = Number(item[numField]);
        if (Number.isFinite(val) && val >= 0) entry[numField] = val;
      }
    }

    normalized.push(entry);
    if (normalized.length >= 20) break;
  }

  return normalized;
};

const buildMediaIdentity = (item) => {
  const pid = normalizePublicId(item?.public_id);
  const resType = inferResourceType(item);
  if (pid) return `${resType}:${pid}`;
  return `${resType}:url:${typeof item?.url === 'string' ? item.url.trim() : ''}`;
};

// @desc    Get all products with filters, search, sort & pagination
// @route   GET /api/products
// @access  Public
export const getProducts = async (req, res, next) => {
  try {
    const {
      category,
      brand,
      condition,
      available_for,
      search,
      sort,
      minPrice,
      maxPrice
    } = req.query;

    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 12, maxLimit: 100 });
    const cleanSearch = typeof search === 'string' ? search.trim().slice(0, 100) : '';
    const cleanCategory = typeof category === 'string' ? category.trim().slice(0, 60) : '';
    const cleanBrand = typeof brand === 'string' ? brand.trim().slice(0, 60) : '';
    const cleanCondition = typeof condition === 'string' ? condition.trim() : '';
    const cleanAvail = typeof available_for === 'string' ? available_for.trim() : '';
    const cleanSort = typeof sort === 'string' ? sort.trim() : '';

    const parseOptionalPrice = (raw) => {
      if (typeof raw !== 'string' && typeof raw !== 'number') return null;
      if (typeof raw === 'string' && !raw.trim()) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num >= 0 ? Math.round(num * 100) / 100 : null;
    };
    const parsedMin = parseOptionalPrice(minPrice);
    const parsedMax = parseOptionalPrice(maxPrice);

    const cacheKey = buildCacheKey('products', {
      category: cleanCategory,
      brand: cleanBrand,
      condition: cleanCondition,
      available_for: cleanAvail,
      search: cleanSearch,
      sort: cleanSort,
      minPrice: parsedMin,
      maxPrice: parsedMax,
      page,
      limit
    });

    const payload = await appCache.getOrLoad(
      cacheKey,
      async () => {
        const andConditions = [{ is_active: true }];

        if (cleanCategory && cleanCategory !== 'all') {
          const singular = cleanCategory.replace(/s$/, '');
          andConditions.push({ category: { $in: [cleanCategory, singular, `${singular}s`] } });
        }
        if (cleanBrand && cleanBrand !== 'all') {
          andConditions.push({ brand: new RegExp(`^${escapeRegex(cleanBrand)}$`, 'i') });
        }
        if (cleanCondition && cleanCondition !== 'all' && VALID_CONDITIONS.has(cleanCondition)) {
          andConditions.push({ condition: cleanCondition });
        }
        if (cleanAvail && cleanAvail !== 'all' && VALID_AVAILABILITY.has(cleanAvail)) {
          andConditions.push({
            $or: [{ available_for: cleanAvail }, { available_for: 'both' }]
          });
        }

        if (parsedMin !== null || parsedMax !== null) {
          const priceFilter = {};
          if (parsedMin !== null) priceFilter.$gte = parsedMin;
          if (parsedMax !== null) priceFilter.$lte = parsedMax;
          andConditions.push({ sale_price: priceFilter });
        }

        if (cleanSearch) {
          const escaped = escapeRegex(cleanSearch);
          const searchRegex = new RegExp(escaped, 'i');
          andConditions.push({
            $or: [
              { title: searchRegex },
              { brand: searchRegex },
              { model: searchRegex },
              { category: searchRegex },
              { description: searchRegex },
              { 'specs.processor': searchRegex },
              { 'specs.ram': searchRegex },
              { 'specs.storage': searchRegex },
              { 'specs.screen_size': searchRegex },
              { 'specs.gpu_model': searchRegex },
              { 'specs.generation': searchRegex },
              { 'specs.operating_system': searchRegex }
            ]
          });
        }

        const query = andConditions.length > 1 ? { $and: andConditions } : andConditions[0];

        let sortQuery = { createdAt: -1 };
        if (cleanSort === 'price_asc') sortQuery = { sale_price: 1 };
        if (cleanSort === 'price_desc') sortQuery = { sale_price: -1 };
        if (cleanSort === 'featured') sortQuery = { is_featured: -1, createdAt: -1 };

        const [products, total] = await Promise.all([
          Product.find(query).sort(sortQuery).skip(skip).limit(limit).lean(),
          Product.countDocuments(query)
        ]);

        return {
          success: true,
          count: products.length,
          total,
          page,
          totalPages: Math.max(1, Math.ceil(total / limit)),
          products
        };
      },
      { ttlMs: 30_000, swrMs: 90_000 }
    );

    res.set('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=600');
    res.status(200).json(payload);
  } catch (error) {
    next(error);
  }
};

// @desc    Get single product by slug or id
// @route   GET /api/products/:slug
// @access  Public (Admin may also inspect inactive products by id/slug)
export const getProductBySlug = async (req, res, next) => {
  try {
    const rawParam = sanitizeString(req.params.slug, 180);
    if (!rawParam) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const isAdmin = Boolean(req.user && req.user.role === 'admin');
    const cacheKey = buildCacheKey('product', { slugOrId: rawParam, isAdmin });
    const cachedResult = await appCache.getOrLoad(
      cacheKey,
      async () => {
        const activeFilter = isAdmin ? {} : { is_active: true };
        const query = isValidObjectId(rawParam)
          ? { $or: [{ slug: rawParam }, { _id: rawParam }], ...activeFilter }
          : { slug: rawParam, ...activeFilter };

        const product = await Product.findOne(query).lean();
        if (!product) {
          return null;
        }

        const related = await Product.find({
          category: product.category,
          _id: { $ne: product._id },
          is_active: true
        })
          .limit(4)
          .lean();

        return { product, related };
      },
      { ttlMs: isAdmin ? 15_000 : 45_000, swrMs: isAdmin ? 30_000 : 120_000, cacheNegative: true, negativeTtlMs: 10_000 }
    );

    if (!cachedResult) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    if (!isAdmin) {
      res.set('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=600');
    } else {
      res.set('Cache-Control', 'private, no-store');
    }
    res.status(200).json({
      success: true,
      product: cachedResult.product,
      related: cachedResult.related
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get featured & hot deal products for home page
// @route   GET /api/products/featured/list
// @access  Public
export const getFeaturedProducts = async (req, res, next) => {
  try {
    const cacheKey = buildCacheKey('featured', { home: true });
    const data = await appCache.getOrLoad(
      cacheKey,
      async () => {
        const [featured, hotDeals] = await Promise.all([
          Product.find({ is_featured: true, is_active: true }).limit(6).lean(),
          Product.find({ is_hot_deal: true, is_active: true }).limit(6).lean()
        ]);
        return { featured, hotDeals };
      },
      { ttlMs: 60_000, swrMs: 120_000 }
    );

    res.set('Cache-Control', 'public, max-age=30, s-maxage=60, stale-while-revalidate=600');
    res.status(200).json({
      success: true,
      featured: data.featured,
      hotDeals: data.hotDeals
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create a new product
// @route   POST /api/products
// @access  Admin only
export const createProduct = async (req, res, next) => {
  try {
    const {
      title,
      description,
      brand,
      model,
      category,
      condition,
      available_for,
      sale_price,
      rental_price_monthly,
      stock_quantity,
      images,
      specs,
      gst_rate,
      is_featured,
      is_hot_deal
    } = req.body || {};

    const cleanTitle = sanitizeString(title, 200);
    const cleanBrand = sanitizeString(brand, 80);
    const cleanCategory = sanitizeString(category, 80);

    if (!cleanTitle || !cleanBrand || !cleanCategory) {
      return res.status(400).json({
        success: false,
        message: 'Product title, brand, and category are required.'
      });
    }

    const baseSlug = slugify(cleanTitle, { lower: true, strict: true }) || 'product';
    let slug = baseSlug;
    let counter = 1;
    while (await Product.findOne({ slug })) {
      slug = `${baseSlug}-${counter}`;
      counter++;
    }

    let finalGstRate = gst_rate !== undefined ? Number(gst_rate) : 18;
    if (gst_rate === undefined) {
      const catObj = await Category.findOne({ slug: cleanCategory });
      if (catObj && catObj.default_gst_rate !== undefined) {
        finalGstRate = catObj.default_gst_rate;
      }
    }
    if (!VALID_GST_RATES.has(finalGstRate)) {
      return res.status(400).json({ success: false, message: 'GST rate must be 0, 5, 12, 18, or 28.' });
    }

    const parsedAvail = VALID_AVAILABILITY.has(available_for) ? available_for : 'both';
    const parsedCond = VALID_CONDITIONS.has(condition) ? condition : 'grade_a_plus';
    const parsedSaleStock = req.body.sale_stock !== undefined
      ? Math.max(0, Number(req.body.sale_stock) || 0)
      : (parsedAvail === 'rent' ? 0 : Math.max(0, Number(stock_quantity) || 1));
    const parsedRentalStock = req.body.rental_stock !== undefined
      ? Math.max(0, Number(req.body.rental_stock) || 0)
      : (parsedAvail === 'sale' ? 0 : Math.max(0, Number(stock_quantity) || 0));

    const resolvedSalePrice = Math.max(0, Number(sale_price !== undefined ? sale_price : req.body.price) || 0);
    const resolvedRentalPrice = Math.max(0, Number(rental_price_monthly !== undefined ? rental_price_monthly : req.body.monthly_rental_price) || 0);
    const is_active = req.body.is_active !== undefined ? Boolean(req.body.is_active) : true;

    const product = await Product.create({
      title: cleanTitle,
      slug,
      description: sanitizeString(description, 5000),
      brand: cleanBrand,
      model: sanitizeString(model, 120),
      category: cleanCategory,
      condition: parsedCond,
      available_for: parsedAvail,
      is_active,
      sale_price: resolvedSalePrice,
      rental_price_monthly: resolvedRentalPrice,
      stock_quantity: Math.max(0, Number(stock_quantity) || (parsedSaleStock + parsedRentalStock) || 1),
      sale_stock: parsedSaleStock,
      rental_stock: parsedRentalStock,
      images: sanitizeImages(images),
      media_layout: sanitizeString(req.body.media_layout, 40) || 'standard',
      specs: sanitizePlainRecord(specs, { maxKeys: 30, maxValueLength: 300 }),
      gst_rate: finalGstRate,
      is_featured: Boolean(is_featured),
      is_hot_deal: Boolean(is_hot_deal)
    });

    invalidateCatalogCaches();

    await logAdminAction(req, {
      action: 'PRODUCT_CREATED',
      target_type: 'product',
      target_id: product._id,
      target_label: product.title,
      summary: `Published product "${product.title}" (${product.category}, ${product.images?.length || 0} media item(s))`
    });

    res.status(201).json({
      success: true,
      message: 'Product created successfully',
      product
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update an existing product
// @route   PUT /api/products/:id
// @access  Admin only
export const updateProduct = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid product identifier' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const updates = pickAllowedFields(req.body, ALLOWED_PRODUCT_UPDATE_FIELDS);
    if (updates.title !== undefined) updates.title = sanitizeString(updates.title, 200);
    if (updates.description !== undefined) updates.description = sanitizeString(updates.description, 5000);
    if (updates.brand !== undefined) updates.brand = sanitizeString(updates.brand, 80);
    if (updates.model !== undefined) updates.model = sanitizeString(updates.model, 120);
    if (updates.category !== undefined) updates.category = sanitizeString(updates.category, 80);
    if (updates.condition !== undefined && !VALID_CONDITIONS.has(updates.condition)) {
      return res.status(400).json({ success: false, message: 'Invalid product condition value' });
    }
    if (updates.available_for !== undefined && !VALID_AVAILABILITY.has(updates.available_for)) {
      return res.status(400).json({ success: false, message: 'Invalid available_for value' });
    }
    if (updates.gst_rate !== undefined && !VALID_GST_RATES.has(Number(updates.gst_rate))) {
      return res.status(400).json({ success: false, message: 'GST rate must be 0, 5, 12, 18, or 28' });
    }
    if (updates.images !== undefined) {
      updates.images = sanitizeImages(updates.images);
    }
    if (updates.specs !== undefined) {
      updates.specs = sanitizePlainRecord(updates.specs, { maxKeys: 30, maxValueLength: 300 });
    }

    for (const numField of ['sale_price', 'rental_price_monthly', 'stock_quantity', 'sale_stock', 'rental_stock']) {
      if (updates[numField] !== undefined) {
        const val = Number(updates[numField]);
        if (!Number.isFinite(val) || val < 0) {
          return res.status(400).json({ success: false, message: `${numField} must be a non-negative number.` });
        }
        updates[numField] = val;
      }
    }

    if (updates.title && updates.title !== product.title) {
      const baseSlug = slugify(updates.title, { lower: true, strict: true }) || 'product';
      let slug = baseSlug;
      let counter = 1;
      while (await Product.findOne({ slug, _id: { $ne: product._id } })) {
        slug = `${baseSlug}-${counter}`;
        counter++;
      }
      updates.slug = slug;
    }

    const previousImages = Array.isArray(product.images) ? [...product.images] : [];

    const updatedProduct = await Product.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    );

    invalidateCatalogCaches();

    if (updates.images !== undefined) {
      const nextKeys = new Set((updatedProduct?.images || []).map(buildMediaIdentity));
      const removedMedia = previousImages.filter((prev) => !nextKeys.has(buildMediaIdentity(prev)));
      if (removedMedia.length > 0) {
        await cleanupOrphanedProductMedia(removedMedia, { excludeProductId: product._id });
      }
    }

    await logAdminAction(req, {
      action: 'PRODUCT_UPDATED',
      target_type: 'product',
      target_id: product._id,
      target_label: updatedProduct?.title || product.title,
      summary: `Updated fields [${Object.keys(updates).join(', ')}] on "${updatedProduct?.title || product.title}"`,
      changes: { updated_fields: Object.keys(updates) }
    });

    res.status(200).json({
      success: true,
      message: 'Product updated successfully',
      product: updatedProduct
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete a product and cascade-delete unreferenced Cloudinary images/videos
// @route   DELETE /api/products/:id
// @access  Admin only
export const deleteProduct = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid product identifier' });
    }

    const product = await Product.findById(req.params.id);
    if (!product) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const mediaToCleanup = Array.isArray(product.images) ? [...product.images] : [];
    const deletedTitle = product.title;
    const deletedCategory = product.category;
    const deletedId = product._id;

    await product.deleteOne();
    invalidateCatalogCaches();

    const cleanupReport = await cleanupOrphanedProductMedia(mediaToCleanup, { excludeProductId: deletedId });

    await logAdminAction(req, {
      action: 'PRODUCT_DELETED',
      target_type: 'product',
      target_id: deletedId,
      target_label: deletedTitle,
      summary: `Deleted product "${deletedTitle}" (${deletedCategory}); purged ${cleanupReport.destroyed.length} Cloudinary asset(s)`
    });

    res.status(200).json({
      success: true,
      message: 'Product and associated Cloudinary media removed successfully'
    });
  } catch (error) {
    next(error);
  }
};
