/**
 * Base Repository Interface
 * Comprehensive database operations for all domain repositories
 */

import type { DeepPartial } from "typeorm";

// Define FilterQuery type for TypeORM compatibility
export type FilterQuery<T> = Partial<T> | any;

export interface BaseRepository<T, ID = string> {
  /**
   * Create a new entity
   */
  create(entity: DeepPartial<T>): Promise<T>;

  /**
   * Create multiple entities
   */
  createMany(entities: DeepPartial<T>[]): Promise<T[]>;

  /**
   * Find entity by ID
   */
  findById(id: ID): Promise<T | null>;

  /**
   * Find entity by ID with population
   */
  findByIdWithPopulate(id: ID, populate: string | string[]): Promise<T | null>;

  /**
   * Find one entity by filters
   */
  findOne(filters: FilterQuery<T>): Promise<T | null>;

  /**
   * Find one entity by filters with population
   */
  findOneWithPopulate(
    filters: FilterQuery<T>,
    populate: string | string[],
  ): Promise<T | null>;

  /**
   * Find multiple entities with optional filtering
   */
  findMany(filters?: FilterQuery<T>): Promise<T[]>;

  /**
   * Find multiple entities with population
   */
  findManyWithPopulate(
    filters: FilterQuery<T>,
    populate: string | string[],
  ): Promise<T[]>;

  /**
   * Update entity by ID
   */
  update(id: ID, updates: Partial<T>): Promise<T>;

  /**
   * Update entity by ID with population
   */
  updateWithPopulate(
    id: ID,
    updates: Partial<T>,
    populate: string | string[],
  ): Promise<T>;

  /**
   * Update multiple entities
   */
  updateMany(
    filters: FilterQuery<T>,
    updates: Partial<T>,
  ): Promise<{ modifiedCount: number }>;

  /**
   * Find one and update
   */
  findOneAndUpdate(
    filters: FilterQuery<T>,
    updates: Partial<T>,
  ): Promise<T | null>;

  /**
   * Delete entity by ID
   */
  delete(id: ID): Promise<boolean>;

  /**
   * Delete multiple entities
   */
  deleteMany(filters: FilterQuery<T>): Promise<{ deletedCount: number }>;

  /**
   * Check if entity exists
   */
  exists(id: ID): Promise<boolean>;

  /**
   * Check if entity exists by filters
   */
  existsByFilters(filters: FilterQuery<T>): Promise<boolean>;

  /**
   * Count entities with optional filtering
   */
  count(filters?: FilterQuery<T>): Promise<number>;

  /**
   * Basic aggregate operations
   */
  aggregate<R = any>(pipeline: any[]): Promise<R[]>;

  /**
   * Count documents using aggregation
   */
  aggregateCount(pipeline: any[]): Promise<number>;

  /**
   * Distinct values
   */
  distinct(field: string, filters?: FilterQuery<T>): Promise<any[]>;

  /**
   * Bulk write operations
   */
  bulkWrite(operations: any[]): Promise<any>;

  /**
   * Find and replace
   */
  findOneAndReplace(
    filters: FilterQuery<T>,
    replacement: Partial<T>,
  ): Promise<T | null>;

  /**
   * Find and delete
   */
  findOneAndDelete(filters: FilterQuery<T>): Promise<T | null>;

  /**
   * Text search (if text index exists)
   */
  textSearch(query: string, filters?: FilterQuery<T>): Promise<T[]>;

  /**
   * Upsert operation (update or insert)
   */
  upsert(filters: FilterQuery<T>, updates: Partial<T>): Promise<T>;
}

/**
 * Paginated Repository Interface
 * For repositories that support pagination
 */
export interface PaginatedRepository<T, ID = string> extends BaseRepository<
  T,
  ID
> {
  /**
   * Find entities with pagination
   */
  findWithPagination(options: {
    page: number;
    limit: number;
    filters?: FilterQuery<T>;
    sort?: Record<string, "asc" | "desc">;
    populate?: string | string[];
  }): Promise<{
    items: T[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  }>;

  /**
   * Find entities with cursor-based pagination
   */
  findWithCursor(options: {
    cursor?: string;
    limit: number;
    filters?: FilterQuery<T>;
    sort?: Record<string, "asc" | "desc">;
    populate?: string | string[];
  }): Promise<{
    items: T[];
    nextCursor: string | null;
    hasNext: boolean;
  }>;
}

/**
 * Searchable Repository Interface
 * For repositories that support text search
 */
export interface SearchableRepository<T, ID = string> extends BaseRepository<
  T,
  ID
> {
  /**
   * Search entities by text query
   */
  search(
    query: string,
    options?: {
      fields?: string[];
      limit?: number;
      filters?: FilterQuery<T>;
      populate?: string | string[];
    },
  ): Promise<T[]>;

  /**
   * Search with pagination
   */
  searchWithPagination(
    query: string,
    options: {
      page: number;
      limit: number;
      fields?: string[];
      filters?: FilterQuery<T>;
      sort?: Record<string, "asc" | "desc">;
      populate?: string | string[];
    },
  ): Promise<{
    items: T[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>;

  /**
   * Advanced search with multiple criteria
   */
  advancedSearch(criteria: {
    textQuery?: string;
    filters?: FilterQuery<T>;
    dateRange?: {
      field: string;
      from?: Date;
      to?: Date;
    };
    numericRange?: {
      field: string;
      min?: number;
      max?: number;
    };
    sort?: Record<string, "asc" | "desc">;
    populate?: string | string[];
  }): Promise<T[]>;
}

/**
 * Aggregation Builder Interface
 * Fluent interface for building aggregation pipelines
 */
export interface AggregationBuilder<T = any> {
  match(filters: Record<string, any>): AggregationBuilder<T>;
  group(groupBy: Record<string, any>): AggregationBuilder<T>;
  sort(sort: Record<string, 1 | -1>): AggregationBuilder<T>;
  limit(limit: number): AggregationBuilder<T>;
  skip(skip: number): AggregationBuilder<T>;
  lookup(options: {
    from: string;
    localField: string;
    foreignField: string;
    as: string;
    pipeline?: any[];
  }): AggregationBuilder<T>;
  unwind(
    path: string,
    options?: { preserveNullAndEmptyArrays?: boolean },
  ): AggregationBuilder<T>;
  project(projection: Record<string, any>): AggregationBuilder<T>;
  addFields(fields: Record<string, any>): AggregationBuilder<T>;
  facet(facets: Record<string, any[]>): AggregationBuilder<T>;
  execute<R = any>(): Promise<R[]>;
  paginate(
    page: number,
    limit: number,
  ): Promise<{
    items: any[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }>;
}

/**
 * Aggregation Repository Interface
 * For repositories that need advanced aggregation capabilities
 */
export interface AggregationRepository<T, ID = string> extends BaseRepository<
  T,
  ID
> {
  /**
   * Aggregate with pagination
   */
  aggregateWithPagination<R = any>(
    pipeline: any[],
    options: {
      page: number;
      limit: number;
    },
  ): Promise<{
    items: R[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  }>;

  /**
   * Aggregate with cursor pagination
   */
  aggregateWithCursor<R = any>(
    pipeline: any[],
    options: {
      cursor?: string;
      limit: number;
      sortField?: string;
    },
  ): Promise<{
    items: R[];
    nextCursor: string | null;
    hasNext: boolean;
  }>;

  /**
   * Faceted aggregation (multiple aggregations in one query)
   */
  aggregateFacet<R = any>(
    facets: Record<string, any[]>,
  ): Promise<Record<string, R[]>>;

  /**
   * Group aggregation with common patterns
   */
  aggregateGroup<R = any>(options: {
    groupBy: FilterQuery<T>;
    operations?: {
      count?: boolean;
      sum?: string[];
      avg?: string[];
      min?: string[];
      max?: string[];
      first?: string[];
      last?: string[];
      push?: string[];
      addToSet?: string[];
    };
    match?: FilterQuery<T>;
    sort?: Record<string, 1 | -1>;
    limit?: number;
  }): Promise<R[]>;

  /**
   * Lookup aggregation (equivalent to populate but more flexible)
   */
  aggregateLookup<R = any>(options: {
    from: string;
    localField: string;
    foreignField: string;
    as: string;
    pipeline?: any[];
    match?: FilterQuery<T>;
    sort?: Record<string, 1 | -1>;
    limit?: number;
  }): Promise<R[]>;

  /**
   * Time-based aggregation (daily, weekly, monthly stats)
   */
  aggregateTimeSeries<R = any>(options: {
    dateField: string;
    granularity: "hour" | "day" | "week" | "month" | "year";
    timezone?: string;
    match?: FilterQuery<T>;
    operations?: {
      count?: boolean;
      sum?: string[];
      avg?: string[];
      min?: string[];
      max?: string[];
    };
    dateRange?: {
      from: Date;
      to: Date;
    };
  }): Promise<R[]>;

  /**
   * Statistical aggregation
   */
  aggregateStats<R = any>(options: {
    fields: string[];
    match?: FilterQuery<T>;
    groupBy?: FilterQuery<T>;
  }): Promise<R[]>;

  /**
   * Geospatial aggregation
   */
  aggregateGeoNear<R = any>(options: {
    near: {
      type: "Point";
      coordinates: [number, number];
    };
    distanceField: string;
    maxDistance?: number;
    spherical?: boolean;
    match?: FilterQuery<T>;
    limit?: number;
  }): Promise<R[]>;

  /**
   * Bucket aggregation (histogram-like grouping)
   */
  aggregateBucket<R = any>(options: {
    groupBy: string;
    boundaries: number[];
    default?: any;
    output?: FilterQuery<T>;
    match?: FilterQuery<T>;
  }): Promise<R[]>;

  /**
   * Auto bucket aggregation
   */
  aggregateAutoBucket<R = any>(options: {
    groupBy: string;
    buckets: number;
    output?: FilterQuery<T>;
    match?: FilterQuery<T>;
  }): Promise<R[]>;

  /**
   * Search aggregation (for text search with aggregation)
   */
  aggregateSearch<R = any>(options: {
    index?: string;
    text?: {
      query: string;
      path: string | string[];
    };
    compound?: any;
    pipeline?: any[];
  }): Promise<R[]>;

  /**
   * Execute complex aggregation with automatic result typing
   */
  aggregateTyped<R>(pipeline: any[], resultType: new () => R): Promise<R[]>;

  /**
   * Build aggregation pipeline with fluent interface
   */
  aggregationBuilder(): AggregationBuilder<T>;

  /**
   * Real-time aggregation with change streams
   */
  watchAggregation<R = any>(
    pipeline: any[],
    options?: {
      fullDocument?: "default" | "updateLookup";
      resumeAfter?: any;
    },
  ): AsyncIterable<R>;
}

/**
 * Analytics Repository Interface
 * For repositories that provide analytics and reporting
 */
export interface AnalyticsRepository<T, ID = string> extends BaseRepository<
  T,
  ID
> {
  /**
   * Get trending data over time periods
   */
  getTrends(options: {
    field: string;
    period: "hour" | "day" | "week" | "month";
    periods: number;
    end_date?: Date;
    filters?: FilterQuery<T>;
  }): Promise<
    Array<{
      period: string;
      value: number;
      change?: number;
      percentChange?: number;
    }>
  >;

  /**
   * Get top N records by criteria
   */
  getTopN<R = any>(options: {
    field: string;
    operation: "count" | "sum" | "avg";
    limit: number;
    filters?: FilterQuery<T>;
    timeRange?: {
      from: Date;
      to: Date;
    };
  }): Promise<R[]>;

  /**
   * Get distribution analysis
   */
  getDistribution(options: {
    field: string;
    buckets?: number;
    range?: { min: number; max: number };
    filters?: FilterQuery<T>;
  }): Promise<
    Array<{
      range: string;
      count: number;
      percentage: number;
    }>
  >;

  /**
   * Get correlation analysis between fields
   */
  getCorrelation(options: {
    fieldX: string;
    fieldY: string;
    filters?: FilterQuery<T>;
  }): Promise<{
    correlation: number;
    pValue?: number;
    strength: "weak" | "moderate" | "strong";
  }>;
}

/**
 * Complete Repository Interface
 * Combines all repository capabilities
 */
export interface CompleteRepository<T, ID = string>
  extends
    BaseRepository<T, ID>,
    PaginatedRepository<T, ID>,
    SearchableRepository<T, ID>,
    AggregationRepository<T, ID>,
    AnalyticsRepository<T, ID> {}
