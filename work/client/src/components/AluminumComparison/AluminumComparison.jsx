import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDispatch, useSelector } from 'react-redux';
import axios from 'axios';
import Select from 'react-select';
import Modal from 'react-bootstrap/Modal';
import Button from 'react-bootstrap/Button';
import Table from '#components/Table/Table';
import { useRecipeContext } from '#components/contexts/RecipeContext.js';
import { getLotesList } from '#components/redux/actions/lotesListAction.js';
import { getRawMaterialsWarehouse } from '#components/redux/actions/warehouseAction.js';
import { getWarehouseAluminum1 } from '#components/redux/actions/warehouseRawMaterialsAction.js';
import { getApiUrl } from '#utils/getApiUrl.js';

const round2 = (value) =>
  Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

const formatKg = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
};

const formatSignedKg = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.00';
  if (num > 0) return `+${num.toFixed(2)}`;
  return num.toFixed(2);
};

const parseNumeric = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(String(val).replace(',', '.'));
  return Number.isFinite(num) ? num : null;
};

const isActualizedEntry = (entry) => Number(entry?.actualized) === 1;

function AluminumComparison() {
  const dispatch = useDispatch();
  const { t } = useTranslation('casting');
  const lotesListBatches = useSelector((state) => state.lotesListBatches);
  const warehouseAluminum1 = useSelector((state) => state.warehouseAluminum1);
  const { list_of_recipes = [] } = useRecipeContext();

  const [consumptions, setConsumptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedBatch, setSelectedBatch] = useState(null);

  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [recordBatch, setRecordBatch] = useState(null);
  const [alu1Type, setAlu1Type] = useState(null);
  const [alu1Qty, setAlu1Qty] = useState('');
  const [alu2Type, setAlu2Type] = useState(null);
  const [alu2Qty, setAlu2Qty] = useState('');
  const [isRecordingAlu, setIsRecordingAlu] = useState(false);

  const [writeOffModalOpen, setWriteOffModalOpen] = useState(false);
  const [isWritingOffWarehouse, setIsWritingOffWarehouse] = useState(false);

  const fetchConsumptions = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await axios.get(
        `${getApiUrl()}/rawMaterialsWarehouse/batch_aluminum_consumption`,
        { withCredentials: true },
      );
      setConsumptions(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Failed to fetch batch aluminum consumptions:', err);
      setError('Failed to load actual aluminum consumption data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    dispatch(getLotesList());
    dispatch(getWarehouseAluminum1());
    fetchConsumptions();
  }, [dispatch, fetchConsumptions]);

  const handleRefresh = () => {
    dispatch(getLotesList());
    dispatch(getWarehouseAluminum1());
    fetchConsumptions();
  };

  const aluminumOptions = useMemo(() => {
    if (!Array.isArray(warehouseAluminum1)) return [];
    const types = [
      ...new Set(warehouseAluminum1.map((item) => item?.type).filter(Boolean)),
    ];
    return types.map((type) => ({ value: type, label: type }));
  }, [warehouseAluminum1]);

  const batchOptions = useMemo(() => {
    const ids = new Set();
    (Array.isArray(lotesListBatches) ? lotesListBatches : []).forEach((row) => {
      const id = Number(row?.batch_id);
      if (Number.isFinite(id)) ids.add(id);
    });
    consumptions.forEach((item) => {
      const id = Number(item?.batch_id);
      if (Number.isFinite(id)) ids.add(id);
    });
    return [...ids]
      .sort((a, b) => b - a)
      .map((id) => ({ value: id, label: String(id) }));
  }, [lotesListBatches, consumptions]);

  const recordBatchEntries = useMemo(() => {
    if (!recordBatch) return [];
    return consumptions.filter(
      (item) => Number(item?.batch_id) === Number(recordBatch.value),
    );
  }, [consumptions, recordBatch]);

  const recordBatchTotal = useMemo(
    () =>
      recordBatchEntries.reduce(
        (sum, item) => sum + (Number(item.quantity) || 0),
        0,
      ),
    [recordBatchEntries],
  );

  const openRecordModal = () => {
    setRecordBatch(null);
    setAlu1Type(null);
    setAlu2Type(null);
    setAlu1Qty('');
    setAlu2Qty('');
    setRecordModalOpen(true);
    dispatch(getWarehouseAluminum1());
  };

  const handleRecordBatchChange = (option) => {
    setRecordBatch(option);
    setAlu1Qty('');
    setAlu2Qty('');

    if (!option) {
      setAlu1Type(null);
      setAlu2Type(null);
      return;
    }

    const rows = (Array.isArray(lotesListBatches) ? lotesListBatches : []).filter(
      (row) => Number(row?.batch_id) === Number(option.value),
    );
    const withType =
      [...rows].reverse().find((row) => row.aluminum_type || row.aluminum_2_type) ||
      null;

    setAlu1Type(
      withType?.aluminum_type
        ? { value: withType.aluminum_type, label: withType.aluminum_type }
        : null,
    );
    setAlu2Type(
      withType?.aluminum_2_type
        ? { value: withType.aluminum_2_type, label: withType.aluminum_2_type }
        : null,
    );
  };

  const handleRecordAluminum = async () => {
    if (!recordBatch?.value) {
      alert(t('selectBatchAlert'));
      return;
    }

    const q1 = Number(alu1Qty) || 0;
    const q2 = Number(alu2Qty) || 0;

    if (q1 <= 0 && q2 <= 0) {
      alert(t('enterQuantityAlert'));
      return;
    }

    if (q1 > 0 && !alu1Type?.value) {
      alert(t('selectAluTypeAlert'));
      return;
    }

    if (q2 > 0 && !alu2Type?.value) {
      alert(t('selectAluTypeAlert'));
      return;
    }

    const items = [];
    if (q1 > 0 && alu1Type?.value) {
      items.push({ type: alu1Type.value, quantity: q1 });
    }
    if (q2 > 0 && alu2Type?.value) {
      items.push({ type: alu2Type.value, quantity: q2 });
    }

    setIsRecordingAlu(true);
    try {
      const res = await axios.post(
        `${getApiUrl()}/rawMaterialsWarehouse/batch_aluminum_consumption`,
        {
          batch_id: recordBatch.value,
          items,
        },
        { withCredentials: true },
      );

      if (Array.isArray(res.data?.newConsumptions)) {
        setConsumptions((prev) => [...prev, ...res.data.newConsumptions]);
      }

      setAlu1Qty('');
      setAlu2Qty('');
      alert(t('writeOffSuccess'));
    } catch (err) {
      console.error('Failed to record aluminum suspension:', err);
      alert(err.response?.data?.message || t('alerts.writeOffFailed'));
    } finally {
      setIsRecordingAlu(false);
    }
  };

  const selectStyles = {
    control: (base) => ({ ...base, minHeight: '32px' }),
    menuPortal: (base) => ({ ...base, zIndex: 9999 }),
  };

  const recipesByArticle = useMemo(() => {
    const map = new Map();
    (Array.isArray(list_of_recipes) ? list_of_recipes : []).forEach((r) => {
      if (r?.article != null) {
        map.set(String(r.article), r);
      }
    });
    return map;
  }, [list_of_recipes]);

  const comparisonRows = useMemo(() => {
    const batchesMap = new Map();

    const ensureBatch = (batchId) => {
      const key = String(batchId);
      if (!batchesMap.has(key)) {
        batchesMap.set(key, {
          batch_id: Number(batchId),
          production_date: '',
          productsSet: new Set(),
          recipesSet: new Set(),
          cakes_qty: 0,
          recipe_alu_1: 0,
          recipe_alu_2: 0,
          recipe_total: 0,
          recipe_by_type: {},
          subBatches: [],
          actual_total: 0,
          actual_by_type: {},
          actual_entries: [],
        });
      }
      return batchesMap.get(key);
    };

    (Array.isArray(lotesListBatches) ? lotesListBatches : []).forEach((row) => {
      if (!row || row.batch_id == null) return;
      const entry = ensureBatch(row.batch_id);

      if (!entry.production_date && row.production_date) {
        entry.production_date = String(row.production_date);
      }
      if (row.product) {
        entry.productsSet.add(String(row.product));
      }
      if (row.recipe) {
        entry.recipesSet.add(String(row.recipe));
      }

      const start = Number(row.cake_id_start);
      const finish = Number(row.cake_id_finish);
      const fallbackCakes =
        Number.isFinite(start) && Number.isFinite(finish) && finish >= start
          ? finish - start + 1
          : 0;
      const cakes = Number(row.quantity_cakes) || fallbackCakes;

      const baseRecipe =
        !row.custom_recipe && row.recipe
          ? recipesByArticle.get(String(row.recipe))
          : null;

      const alu1PerCake =
        parseNumeric(row.aluminum_paste) ??
        parseNumeric(baseRecipe?.aluminum_paste) ??
        0;
      const alu2PerCake =
        parseNumeric(row.aluminum_paste_2) ??
        parseNumeric(baseRecipe?.aluminum_paste_2) ??
        0;

      const rowAlu1 = round2(alu1PerCake * cakes);
      const rowAlu2 = round2(alu2PerCake * cakes);
      const rowTotal = round2(rowAlu1 + rowAlu2);

      entry.cakes_qty += cakes;
      entry.recipe_alu_1 = round2(entry.recipe_alu_1 + rowAlu1);
      entry.recipe_alu_2 = round2(entry.recipe_alu_2 + rowAlu2);
      entry.recipe_total = round2(entry.recipe_total + rowTotal);

      if (rowAlu1 > 0 && row.aluminum_type) {
        const t1 = String(row.aluminum_type);
        entry.recipe_by_type[t1] = round2((entry.recipe_by_type[t1] || 0) + rowAlu1);
      }
      if (rowAlu2 > 0 && row.aluminum_2_type) {
        const t2 = String(row.aluminum_2_type);
        entry.recipe_by_type[t2] = round2((entry.recipe_by_type[t2] || 0) + rowAlu2);
      }

      entry.subBatches.push({
        id: row.id,
        sub_batch_id: row.sub_batch_id,
        production_date: row.production_date || '',
        product: row.product || '',
        recipe: row.recipe || '',
        cakes,
        alu1PerCake,
        alu2PerCake,
        alu1Type: row.aluminum_type || '',
        alu2Type: row.aluminum_2_type || '',
        rowAlu1,
        rowAlu2,
        rowTotal,
      });
    });

    (Array.isArray(consumptions) ? consumptions : []).forEach((item) => {
      if (!item || item.batch_id == null) return;
      const entry = ensureBatch(item.batch_id);
      const qty = parseNumeric(item.quantity) || 0;
      const aluType = item.aluminum_type ? String(item.aluminum_type) : 'Unknown';

      if (!entry.production_date && item.date) {
        entry.production_date = String(item.date);
      }

      entry.actual_total = round2(entry.actual_total + qty);
      entry.actual_by_type[aluType] = round2(
        (entry.actual_by_type[aluType] || 0) + qty,
      );
      entry.actual_entries.push(item);
    });

    return Array.from(batchesMap.values())
      .map((entry) => {
        const openEntries = entry.actual_entries.filter(
          (item) => !isActualizedEntry(item),
        );
        const hasSettledEntries = entry.actual_entries.some(isActualizedEntry);
        const fullyActualized =
          entry.actual_entries.length > 0 && openEntries.length === 0;
        const historicalDiff = round2(entry.actual_total - entry.recipe_total);
        const openDiff = fullyActualized
          ? 0
          : hasSettledEntries
            ? round2(
                openEntries.reduce(
                  (sum, item) => sum + (parseNumeric(item.quantity) || 0),
                  0,
                ),
              )
            : historicalDiff;
        const diffPercent =
          entry.recipe_total > 0
            ? round2((historicalDiff / entry.recipe_total) * 100)
            : null;

        const actualTypesSummary = Object.entries(entry.actual_by_type)
          .map(([type, qty]) => `${type}: ${formatKg(qty)} kg`)
          .join(', ');

        entry.subBatches.sort(
          (a, b) => Number(a.sub_batch_id || 0) - Number(b.sub_batch_id || 0),
        );

        return {
          batch_id: entry.batch_id,
          production_date: entry.production_date,
          product: Array.from(entry.productsSet).join(', '),
          recipe: Array.from(entry.recipesSet).join(', '),
          cakes_qty: entry.cakes_qty,
          recipe_alu_1: entry.recipe_alu_1,
          recipe_alu_2: entry.recipe_alu_2,
          recipe_total: entry.recipe_total,
          actual_total: entry.actual_total,
          diff: historicalDiff,
          open_diff: openDiff,
          fullyActualized,
          diff_percent: diffPercent,
          actual_types_summary: actualTypesSummary,
          actual_by_type: entry.actual_by_type,
          recipe_by_type: entry.recipe_by_type,
          subBatches: entry.subBatches,
          actual_entries: entry.actual_entries,
        };
      })
      .sort((a, b) => b.batch_id - a.batch_id);
  }, [lotesListBatches, consumptions, recipesByArticle]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return comparisonRows.filter((row) => {
      if (statusFilter === 'with_actual' && row.actual_entries.length === 0) {
        return false;
      }
      if (statusFilter === 'without_actual' && row.actual_entries.length > 0) {
        return false;
      }
      if (statusFilter === 'discrepancy' && Math.abs(row.diff) < 0.01) {
        return false;
      }

      if (dateFrom && (!row.production_date || row.production_date < dateFrom)) {
        return false;
      }
      if (dateTo && (!row.production_date || row.production_date > dateTo)) {
        return false;
      }

      if (q) {
        const haystack = [
          row.batch_id,
          row.production_date,
          row.product,
          row.recipe,
          row.actual_types_summary,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [comparisonRows, searchQuery, dateFrom, dateTo, statusFilter]);

  const summary = useMemo(() => {
    let totalRecipe = 0;
    let totalActual = 0;
    let totalCakes = 0;

    let totalDiff = 0;

    filteredRows.forEach((row) => {
      totalRecipe += row.recipe_total;
      totalActual += row.actual_total;
      totalCakes += row.cakes_qty;
      totalDiff += Number(row.open_diff) || 0;
    });

    totalRecipe = round2(totalRecipe);
    totalActual = round2(totalActual);
    totalDiff = round2(totalDiff);
    const totalDiffPercent =
      totalRecipe > 0 ? round2((totalDiff / totalRecipe) * 100) : null;

    return {
      batchesCount: filteredRows.length,
      totalCakes,
      totalRecipe,
      totalActual,
      totalDiff,
      totalDiffPercent,
    };
  }, [filteredRows]);

  const actualization = useMemo(() => {
    const recipeByType = {};
    const actualByType = {};
    const consumptionIds = [];

    comparisonRows.forEach((row) => {
      const entries = row.actual_entries || [];
      const openEntries = entries.filter((item) => !isActualizedEntry(item));
      const hasSettledEntries = entries.some(isActualizedEntry);
      const fullyActualized = entries.length > 0 && openEntries.length === 0;
      if (fullyActualized) return;

      openEntries.forEach((item) => {
        if (item.id != null) consumptionIds.push(item.id);
        const type = item.aluminum_type ? String(item.aluminum_type) : 'Unknown';
        const qty = parseNumeric(item.quantity) || 0;
        actualByType[type] = round2((actualByType[type] || 0) + qty);
      });

      if (!hasSettledEntries) {
        Object.entries(row.recipe_by_type || {}).forEach(([type, qty]) => {
          recipeByType[type] = round2(
            (recipeByType[type] || 0) + Number(qty || 0),
          );
        });
      }
    });

    const rows = [
      ...new Set([...Object.keys(recipeByType), ...Object.keys(actualByType)]),
    ]
      .map((type) => ({
        type,
        diff: round2(
          Math.abs((actualByType[type] || 0) - (recipeByType[type] || 0)),
        ),
      }))
      .filter((row) => row.diff >= 0.01)
      .sort((a, b) => a.type.localeCompare(b.type));

    return { rows, consumptionIds };
  }, [comparisonRows]);

  const openWriteOffModal = () => {
    setWriteOffModalOpen(true);
  };

  const handleWriteOffDifference = async () => {
    const materials = actualization.rows.map((row) => ({
      type: `Aluminum|${row.type}`,
      quantity: row.diff,
    }));

    if (materials.length === 0 && actualization.consumptionIds.length === 0) {
      alert(t('alerts.nothingToWriteOff'));
      return;
    }

    setIsWritingOffWarehouse(true);
    try {
      const res = await axios.post(
        `${getApiUrl()}/rawMaterialsWarehouse/batch_aluminum_actualization`,
        {
          materials,
          consumption_ids: actualization.consumptionIds,
        },
        { withCredentials: true },
      );

      const actualizedIds = new Set(res.data?.actualizedIds || []);
      if (actualizedIds.size > 0) {
        setConsumptions((prev) =>
          prev.map((item) =>
            actualizedIds.has(item.id) ? { ...item, actualized: 1 } : item,
          ),
        );
      }

      dispatch(getWarehouseAluminum1());
      dispatch(getRawMaterialsWarehouse());
      setWriteOffModalOpen(false);
      alert(t('writeOffWarehouseSuccess'));
    } catch (err) {
      console.error('Failed to write off aluminum difference:', err);
      const message = err.response?.data?.message || t('alerts.writeOffFailed');
      const shortageDetails = Array.isArray(err.response?.data?.shortageDetails)
        ? err.response.data.shortageDetails
        : [];

      if (shortageDetails.length === 0) {
        alert(message);
        return;
      }

      const details = shortageDetails
        .map((item) => {
          const material = String(item.material || item.subtype || '')
            .replace(/^Aluminum\|/, '');
          return `${material}: required ${item.required}, available ${item.available}, shortage ${item.shortage}`;
        })
        .join('\n');
      alert(`${message}\n\n${details}`);
    } finally {
      setIsWritingOffWarehouse(false);
    }
  };

  const columns = useMemo(
    () => [
      {
        Header: 'Batch ID',
        accessor: 'batch_id',
      },
      {
        Header: 'Date',
        accessor: 'production_date',
        Cell: ({ value }) => value || '—',
      },
      {
        Header: 'Product',
        accessor: 'product',
        Cell: ({ value }) => value || '—',
      },
      {
        Header: 'Recipe',
        accessor: 'recipe',
        Cell: ({ value }) => value || '—',
      },
      {
        Header: 'Cakes, qty',
        accessor: 'cakes_qty',
      },
      {
        Header: 'Recipe Alu 1 (kg)',
        accessor: 'recipe_alu_1',
        Cell: ({ value }) => formatKg(value),
      },
      {
        Header: 'Recipe Alu 2 (kg)',
        accessor: 'recipe_alu_2',
        Cell: ({ value }) => formatKg(value),
      },
      {
        Header: 'Recipe Total (kg)',
        accessor: 'recipe_total',
        Cell: ({ value }) => <strong>{formatKg(value)}</strong>,
      },
      {
        Header: 'Actual Total (kg)',
        accessor: 'actual_total',
        Cell: ({ row, value }) => (
          <div>
            <strong>{formatKg(value)}</strong>
            {row.original.actual_types_summary ? (
              <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                {row.original.actual_types_summary}
              </div>
            ) : (
              <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                No write-offs
              </div>
            )}
          </div>
        ),
      },
      {
        Header: 'Diff (Actual - Recipe, kg)',
        accessor: 'diff',
        Cell: ({ value }) => {
          const color =
            value > 0.009 ? '#dc2626' : value < -0.009 ? '#16a34a' : '#475569';
          return (
            <span style={{ color, fontWeight: 600 }}>
              {formatSignedKg(value)}
            </span>
          );
        },
      },
      {
        Header: 'Diff (%)',
        accessor: 'diff_percent',
        Cell: ({ value }) => {
          if (value === null || value === undefined) return '—';
          const color =
            value > 0.009 ? '#dc2626' : value < -0.009 ? '#16a34a' : '#475569';
          return (
            <span style={{ color, fontWeight: 600 }}>
              {value > 0 ? `+${value.toFixed(1)}%` : `${value.toFixed(1)}%`}
            </span>
          );
        },
      },
      {
        Header: 'Actualized',
        accessor: 'fullyActualized',
        Cell: ({ value }) =>
          value ? (
            <span
              title="Actualized"
              style={{
                display: 'inline-block',
                width: 14,
                height: 14,
                borderRadius: '50%',
                background: '#16a34a',
              }}
            />
          ) : null,
      },
    ],
    [],
  );

  const diffColor =
    summary.totalDiff > 0.009
      ? '#dc2626'
      : summary.totalDiff < -0.009
        ? '#16a34a'
        : '#0f172a';

  return (
    <div style={{ padding: '16px 20px' }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '12px',
          marginBottom: '16px',
        }}
      >
        <div
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '12px 16px',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
            Batches / Cakes
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700 }}>
            {summary.batchesCount}{' '}
            <span style={{ fontSize: '0.9rem', fontWeight: 500, color: '#64748b' }}>
              ({summary.totalCakes} cakes)
            </span>
          </div>
        </div>

        <div
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '12px 16px',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
            Recipe Aluminum (Lotes List)
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#0f172a' }}>
            {formatKg(summary.totalRecipe)} kg
          </div>
        </div>

        <div
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '12px 16px',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
            Actual Aluminum (BatchAluminumConsumptions)
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700, color: '#0f172a' }}>
            {formatKg(summary.totalActual)} kg
          </div>
        </div>

        <div
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: '10px',
            padding: '12px 16px',
          }}
        >
          <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
            Total Difference (Actual - Recipe)
          </div>
          <div style={{ fontSize: '1.35rem', fontWeight: 700, color: diffColor }}>
            {formatSignedKg(summary.totalDiff)} kg
            {summary.totalDiffPercent !== null && (
              <span style={{ fontSize: '0.9rem', marginLeft: '6px' }}>
                ({summary.totalDiffPercent > 0 ? '+' : ''}
                {summary.totalDiffPercent.toFixed(1)}%)
              </span>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div
          style={{
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            padding: '10px 14px',
            borderRadius: '8px',
            marginBottom: '12px',
          }}
        >
          {error}
        </div>
      )}

      <Table
        COLUMN_DATA={columns}
        dataOfTable={filteredRows}
        variant="card"
        hideTitle
        emptyTitle="No batches match your filters"
        emptySubtitle="Try clearing the search query or date range."
        handleRowClick={(row) => setSelectedBatch(row.original)}
        renderToolbar={() => (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '10px',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '12px',
              background: '#fff',
              border: '1px solid #e2e8f0',
              borderRadius: '10px',
              padding: '10px 14px',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: '10px',
                alignItems: 'center',
              }}
            >
              <input
                type="text"
                className="form-control form-control-sm"
                style={{ width: '230px' }}
                placeholder="Search batch, product, recipe, type..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <select
                className="form-select form-select-sm"
                style={{ width: '190px' }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All batches</option>
                <option value="with_actual">With actual write-offs</option>
                <option value="without_actual">No actual write-offs</option>
                <option value="discrepancy">With discrepancy</option>
              </select>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>From:</span>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>To:</span>
                <input
                  type="date"
                  className="form-control form-control-sm"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
              {(searchQuery || dateFrom || dateTo || statusFilter !== 'all') && (
                <Button
                  size="sm"
                  variant="outline-secondary"
                  onClick={() => {
                    setSearchQuery('');
                    setDateFrom('');
                    setDateTo('');
                    setStatusFilter('all');
                  }}
                >
                  Reset
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <Button size="sm" variant="success" onClick={openRecordModal}>
                {t('aluminumSuspensionTitle')}
              </Button>
              <Button size="sm" variant="warning" onClick={openWriteOffModal}>
                {t('writeOffDifferenceButton')}
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={handleRefresh}
                disabled={loading}
              >
                {loading ? 'Loading...' : 'Refresh'}
              </Button>
            </div>
          </div>
        )}
      />

      <Modal
        show={writeOffModalOpen}
        onHide={() => {
          if (!isWritingOffWarehouse) setWriteOffModalOpen(false);
        }}
        size="lg"
        centered
      >
        <Modal.Header closeButton>
          <Modal.Title>{t('writeOffDifferenceTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {actualization.rows.length === 0 ? (
            <p style={{ color: '#64748b', marginBottom: 0 }}>
              {t('noAluminumDifference')}
            </p>
          ) : (
            <div className="table-responsive">
              <table className="table table-sm table-bordered align-middle mb-0">
                <thead>
                  <tr>
                    <th>{t('aluminumTypeColumn')}</th>
                    <th>{t('absDiffColumn')}</th>
                  </tr>
                </thead>
                <tbody>
                  {actualization.rows.map((row) => (
                    <tr key={row.type}>
                      <td>{row.type}</td>
                      <td>{formatKg(row.diff)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button
            variant="secondary"
            onClick={() => setWriteOffModalOpen(false)}
            disabled={isWritingOffWarehouse}
          >
            {t('modal.cancel')}
          </Button>
          <Button
            variant="warning"
            onClick={handleWriteOffDifference}
            disabled={
              isWritingOffWarehouse ||
              (actualization.rows.length === 0 &&
                actualization.consumptionIds.length === 0)
            }
          >
            {isWritingOffWarehouse ? t('modal.saving') : t('writeOffButton')}
          </Button>
        </Modal.Footer>
      </Modal>

      <Modal
        show={recordModalOpen}
        onHide={() => setRecordModalOpen(false)}
        centered
      >
        <Modal.Header closeButton>
          <Modal.Title>{t('aluminumSuspensionTitle')}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          <div
            style={{
              padding: 16,
              borderRadius: 14,
              backgroundColor: '#e9ecef',
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 14px',
                marginBottom: 10,
                borderRadius: 8,
                backgroundColor: '#495057',
                color: '#fff',
                fontWeight: 600,
                boxShadow: '0 2px 5px rgba(0,0,0,0.16)',
              }}
            >
              <span>{t('aluminumSuspensionTitle')}</span>
            </div>

            <div
              style={{
                width: '100%',
                border: '1px solid #ced4da',
                borderRadius: '10px',
                padding: '12px 14px',
                backgroundColor: '#fff',
              }}
            >
              <div style={{ marginBottom: 10 }}>
                <label
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: '#6c757d',
                    marginBottom: 2,
                    display: 'block',
                  }}
                >
                  {t('batchId')}
                </label>
                <Select
                  placeholder={t('batchId')}
                  options={batchOptions}
                  value={recordBatch}
                  onChange={handleRecordBatchChange}
                  isClearable
                  styles={selectStyles}
                  menuPortalTarget={document.body}
                />
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.2fr 1fr',
                  gap: 10,
                  marginBottom: 8,
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      color: '#6c757d',
                      marginBottom: 2,
                      display: 'block',
                    }}
                  >
                    {t('aluminum1')}
                  </label>
                  <Select
                    placeholder={t('modal.selectType')}
                    options={aluminumOptions}
                    value={alu1Type}
                    onChange={setAlu1Type}
                    isClearable
                    styles={selectStyles}
                    menuPortalTarget={document.body}
                  />
                </div>
                <div>
                  <label
                    style={{
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      color: '#6c757d',
                      marginBottom: 2,
                      display: 'block',
                    }}
                  >
                    {t('qtyKg')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-control form-control-sm"
                    placeholder="0.00"
                    value={alu1Qty}
                    onChange={(e) => setAlu1Qty(e.target.value)}
                    style={{ height: '38px' }}
                  />
                </div>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1.2fr 1fr',
                  gap: 10,
                  marginBottom: 10,
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      color: '#6c757d',
                      marginBottom: 2,
                      display: 'block',
                    }}
                  >
                    {t('aluminum2')}
                  </label>
                  <Select
                    placeholder={t('modal.selectType')}
                    options={aluminumOptions}
                    value={alu2Type}
                    onChange={setAlu2Type}
                    isClearable
                    styles={selectStyles}
                    menuPortalTarget={document.body}
                  />
                </div>
                <div>
                  <label
                    style={{
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      color: '#6c757d',
                      marginBottom: 2,
                      display: 'block',
                    }}
                  >
                    {t('qtyKg')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className="form-control form-control-sm"
                    placeholder="0.00"
                    value={alu2Qty}
                    onChange={(e) => setAlu2Qty(e.target.value)}
                    style={{ height: '38px' }}
                  />
                </div>
              </div>

              <Button
                variant="success"
                size="sm"
                className="w-100"
                style={{ fontWeight: 600 }}
                onClick={handleRecordAluminum}
                disabled={isRecordingAlu}
              >
                {isRecordingAlu ? t('modal.saving') : t('writeOffButton')}
              </Button>
            </div>

            <div style={{ marginTop: 10 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 4,
                }}
              >
                <span
                  style={{
                    fontSize: '0.85rem',
                    fontWeight: 600,
                    color: '#495057',
                  }}
                >
                  {t('batchWrittenOffTotal')}
                </span>
                <span
                  style={{
                    fontSize: '0.95rem',
                    fontWeight: 700,
                    color: '#28a745',
                  }}
                >
                  {recordBatchTotal.toFixed(2)} {t('kg')}
                </span>
              </div>

              <div
                style={{
                  maxHeight: 80,
                  overflowY: 'auto',
                  fontSize: '0.8rem',
                  backgroundColor: '#fff',
                  border: '1px solid #ced4da',
                  borderRadius: 8,
                  padding: '6px 10px',
                }}
              >
                {recordBatchEntries.length === 0 ? (
                  <div
                    style={{
                      color: '#6c757d',
                      fontStyle: 'italic',
                      padding: '2px 0',
                    }}
                  >
                    {t('noAluminumWrittenOffYet')}
                  </div>
                ) : (
                  recordBatchEntries.map((item, idx) => (
                    <div
                      key={item.id || idx}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '3px 0',
                        borderBottom:
                          idx < recordBatchEntries.length - 1
                            ? '1px dashed #dee2e6'
                            : 'none',
                      }}
                    >
                      <span>
                        <strong>{item.aluminum_type}</strong>
                        {item.date ? ` (${item.date})` : ''}
                      </span>
                      <span style={{ fontWeight: 600 }}>
                        {Number(item.quantity).toFixed(2)} {t('kg')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </Modal.Body>
      </Modal>

      <Modal
        show={Boolean(selectedBatch)}
        onHide={() => setSelectedBatch(null)}
        size="lg"
        centered
      >
        <Modal.Header closeButton>
          <Modal.Title>
            Batch #{selectedBatch?.batch_id} — Aluminum Comparison
          </Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {selectedBatch && (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: '10px',
                  marginBottom: '16px',
                  padding: '10px 12px',
                  background: '#f8fafc',
                  borderRadius: '8px',
                  border: '1px solid #e2e8f0',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                    Recipe Total
                  </div>
                  <div style={{ fontWeight: 700 }}>
                    {formatKg(selectedBatch.recipe_total)} kg
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                    Actual Total
                  </div>
                  <div style={{ fontWeight: 700 }}>
                    {formatKg(selectedBatch.actual_total)} kg
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: '0.75rem', color: '#64748b' }}>
                    Difference (Actual - Recipe)
                  </div>
                  <div
                    style={{
                      fontWeight: 700,
                      color:
                        selectedBatch.diff > 0.009
                          ? '#dc2626'
                          : selectedBatch.diff < -0.009
                            ? '#16a34a'
                            : '#475569',
                    }}
                  >
                    {formatSignedKg(selectedBatch.diff)} kg
                    {selectedBatch.diff_percent !== null &&
                      ` (${selectedBatch.diff_percent > 0 ? '+' : ''}${selectedBatch.diff_percent.toFixed(1)}%)`}
                  </div>
                </div>
              </div>

              <h6 style={{ marginBottom: '8px' }}>
                Recipe Breakdown (Lotes List)
              </h6>
              {selectedBatch.subBatches.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: '0.85rem' }}>
                  No records in Lotes List for this batch.
                </p>
              ) : (
                <div className="table-responsive" style={{ marginBottom: '16px' }}>
                  <table className="table table-sm table-bordered">
                    <thead>
                      <tr>
                        <th>Sub-batch</th>
                        <th>Date</th>
                        <th>Product</th>
                        <th>Recipe</th>
                        <th>Cakes</th>
                        <th>Alu 1/cake</th>
                        <th>Alu 2/cake</th>
                        <th>Total (kg)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBatch.subBatches.map((sb, idx) => (
                        <tr key={sb.id || idx}>
                          <td>{sb.sub_batch_id ?? '—'}</td>
                          <td>{sb.production_date || '—'}</td>
                          <td>{sb.product || '—'}</td>
                          <td>{sb.recipe || '—'}</td>
                          <td>{sb.cakes}</td>
                          <td>
                            {sb.alu1PerCake}
                            {sb.alu1Type ? ` (${sb.alu1Type})` : ''}
                          </td>
                          <td>
                            {sb.alu2PerCake}
                            {sb.alu2Type ? ` (${sb.alu2Type})` : ''}
                          </td>
                          <td>
                            <strong>{formatKg(sb.rowTotal)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <h6 style={{ marginBottom: '8px' }}>
                Actual Write-offs (BatchAluminumConsumptions)
              </h6>
              {selectedBatch.actual_entries.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: '0.85rem' }}>
                  No aluminum write-offs recorded for this batch.
                </p>
              ) : (
                <div className="table-responsive">
                  <table className="table table-sm table-bordered">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Date</th>
                        <th>Aluminum Type</th>
                        <th>Quantity (kg)</th>
                        <th>Actualized</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedBatch.actual_entries.map((item, idx) => (
                        <tr key={item.id || idx}>
                          <td>{item.id}</td>
                          <td>{item.date || '—'}</td>
                          <td>{item.aluminum_type}</td>
                          <td>
                            <strong>{formatKg(item.quantity)}</strong>
                          </td>
                          <td>
                            {isActualizedEntry(item) ? (
                              <span
                                title="Actualized"
                                style={{
                                  display: 'inline-block',
                                  width: 14,
                                  height: 14,
                                  borderRadius: '50%',
                                  background: '#16a34a',
                                }}
                              />
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" onClick={() => setSelectedBatch(null)}>
            Close
          </Button>
        </Modal.Footer>
      </Modal>
    </div>
  );
}

export default AluminumComparison;
