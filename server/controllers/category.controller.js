import slugify from 'slugify';
import Category from '../models/Category.js';
import Product from '../models/Product.js';
import { appCache, buildCacheKey, invalidateCategoryCaches } from '../utils/cache.js';
import { isValidObjectId, sanitizeString } from '../middleware/validate.js';
import { logAdminAction } from '../utils/auditLogger.js';

const VALID_GST_RATES = new Set([0, 5, 12, 18, 28]);

export const getCategories = async (req, res, next) => {
  try {
    const cacheKey = buildCacheKey('categories', { all: true });
    const enriched = await appCache.getOrLoad(
      cacheKey,
      async () => {
        const [categories, categoryCounts] = await Promise.all([
          Category.find().sort({ sort_order: 1, createdAt: 1 }).lean(),
          Product.aggregate([
            { $group: { _id: '$category', count: { $sum: 1 } } }
          ])
        ]);

        const countMap = new Map(categoryCounts.map((entry) => [String(entry._id), entry.count]));

        return categories.map((c) => {
          const candidateKeys = new Set([
            c.slug,
            c.slug.replace(/s$/, ''),
            `${c.slug}s`,
            c.name
          ]);
          let count = 0;
          for (const key of candidateKeys) {
            count += countMap.get(key) || 0;
          }
          return {
            ...c,
            product_count: count
          };
        });
      },
      { ttlMs: 60_000, swrMs: 120_000 }
    );

    res.set('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600');
    res.status(200).json({ success: true, count: enriched.length, categories: enriched });
  } catch (error) {
    next(error);
  }
};

export const createCategory = async (req, res, next) => {
  try {
    const { name, slug: customSlug, default_gst_rate, hsn_sac, description, icon, sort_order, is_active } = req.body;
    const cleanName = sanitizeString(name, 80);
    if (!cleanName) {
      return res.status(400).json({ success: false, message: 'Category name is required' });
    }

    const cleanCustomSlug = sanitizeString(customSlug, 80);
    const rawSlug = cleanCustomSlug || cleanName;
    const slug = slugify(rawSlug, { lower: true, strict: true });
    if (!slug) {
      return res.status(400).json({ success: false, message: 'Valid category slug could not be generated' });
    }

    const parsedGst = default_gst_rate !== undefined ? Number(default_gst_rate) : 18;
    if (!VALID_GST_RATES.has(parsedGst)) {
      return res.status(400).json({ success: false, message: 'GST rate must be one of 0, 5, 12, 18, or 28' });
    }

    // Check if category or slug already exists
    const existing = await Category.findOne({ $or: [{ name: cleanName }, { slug }] });
    if (existing) {
      return res.status(400).json({ success: false, message: 'A category with this name or slug already exists.' });
    }

    const category = await Category.create({
      name: cleanName,
      slug,
      default_gst_rate: parsedGst,
      hsn_sac: sanitizeString(hsn_sac, 30),
      description: sanitizeString(description, 500),
      icon: sanitizeString(icon, 40) || 'laptop',
      sort_order: Number.isFinite(Number(sort_order)) ? Number(sort_order) : 0,
      is_active: typeof is_active === 'boolean' ? is_active : true
    });

    invalidateCategoryCaches();
    await logAdminAction(req, {
      action: 'CATEGORY_CREATED',
      target_type: 'category',
      target_id: category._id,
      target_label: category.name,
      summary: `Created hardware category "${category.name}" (slug: ${category.slug})`
    });
    res.status(201).json({ success: true, message: 'Category created successfully', category });
  } catch (error) {
    next(error);
  }
};

export const updateCategory = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid category identifier' });
    }

    const { name, slug: customSlug, default_gst_rate, hsn_sac, description, icon, sort_order, is_active } = req.body;
    const category = await Category.findById(req.params.id);

    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    const cleanName = sanitizeString(name, 80);
    if (cleanName) {
      category.name = cleanName;
    }
    const cleanCustomSlug = sanitizeString(customSlug, 80);
    if (cleanCustomSlug) {
      const nextSlug = slugify(cleanCustomSlug, { lower: true, strict: true });
      if (nextSlug) category.slug = nextSlug;
    }
    if (default_gst_rate !== undefined) {
      const parsedGst = Number(default_gst_rate);
      if (!VALID_GST_RATES.has(parsedGst)) {
        return res.status(400).json({ success: false, message: 'GST rate must be one of 0, 5, 12, 18, or 28' });
      }
      category.default_gst_rate = parsedGst;
    }
    if (hsn_sac !== undefined) category.hsn_sac = sanitizeString(hsn_sac, 30);
    if (description !== undefined) category.description = sanitizeString(description, 500);
    if (icon) category.icon = sanitizeString(icon, 40);
    if (sort_order !== undefined && Number.isFinite(Number(sort_order))) category.sort_order = Number(sort_order);
    if (typeof is_active === 'boolean') category.is_active = is_active;

    await category.save();
    invalidateCategoryCaches();
    await logAdminAction(req, {
      action: 'CATEGORY_UPDATED',
      target_type: 'category',
      target_id: category._id,
      target_label: category.name,
      summary: `Updated hardware category "${category.name}" (slug: ${category.slug})`
    });
    res.status(200).json({ success: true, message: 'Category updated successfully', category });
  } catch (error) {
    next(error);
  }
};

export const deleteCategory = async (req, res, next) => {
  try {
    if (!isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid category identifier' });
    }

    const category = await Category.findById(req.params.id);
    if (!category) {
      return res.status(404).json({ success: false, message: 'Category not found' });
    }

    // Safety check: check if any products exist in this category
    const productCount = await Product.countDocuments({
      $or: [
        { category: category.slug },
        { category: category.slug.replace(/s$/, '') },
        { category: category.slug + 's' },
        { category: category.name }
      ]
    });

    if (productCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete category: ${productCount} active products are currently assigned to this category. Please reassign those products first.`
      });
    }

    const deletedCatName = category.name;
    const deletedCatId = category._id;
    await category.deleteOne();
    invalidateCategoryCaches();
    await logAdminAction(req, {
      action: 'CATEGORY_DELETED',
      target_type: 'category',
      target_id: deletedCatId,
      target_label: deletedCatName,
      summary: `Deleted hardware category "${deletedCatName}"`
    });
    res.status(200).json({ success: true, message: 'Category deleted successfully' });
  } catch (error) {
    next(error);
  }
};
