/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, Component, ErrorInfo, ReactNode } from 'react';
import { 
  LayoutDashboard, 
  Package, 
  ShoppingCart, 
  Users, 
  LogOut, 
  Plus, 
  Minus, 
  Search, 
  AlertTriangle, 
  TrendingUp, 
  Clock, 
  ChevronRight, 
  Trash2, 
  Edit2, 
  Save, 
  X,
  User as UserIcon,
  Phone,
  Mail,
  History,
  IndianRupee,
  Beef,
  ArrowRightLeft,
  Settings,
  RefreshCw,
  Star,
  MessageSquare,
  CheckCircle2,
  Download,
  Filter,
  Calendar,
  FileText,
  Table as TableIcon
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  signOut, 
  User as FirebaseUser 
} from 'firebase/auth';
import { 
  collection, 
  query, 
  onSnapshot, 
  addDoc, 
  updateDoc, 
  doc, 
  deleteDoc, 
  serverTimestamp, 
  orderBy, 
  limit, 
  where,
  getDoc,
  setDoc,
  Timestamp,
  increment,
  writeBatch
} from 'firebase/firestore';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { format, subDays, startOfDay, endOfDay, isWithinInterval } from 'date-fns';
import { jsPDF } from 'jspdf';
import 'jspdf-autotable';
import * as XLSX from 'xlsx';

import { auth, db } from './firebase';

// --- Utility Functions ---
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

function safeToDate(timestamp: any): Date | null {
  if (!timestamp) return null;
  if (typeof timestamp.toDate === 'function') return timestamp.toDate();
  if (timestamp instanceof Date) return timestamp;
  if (typeof timestamp === 'object' && timestamp.seconds !== undefined) {
    return new Date(timestamp.seconds * 1000);
  }
  return null;
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Error Boundary ---
class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean, error: any }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }

  componentDidCatch(error: any, errorInfo: ErrorInfo) {
    console.error("ErrorBoundary caught an error", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      let errorMessage = "Something went wrong.";
      try {
        const parsed = JSON.parse(this.state.error.message);
        if (parsed.error) errorMessage = parsed.error;
      } catch (e) {
        errorMessage = this.state.error.message || errorMessage;
      }

      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-6">
          <Card className="max-w-md w-full p-8 text-center">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <AlertTriangle className="w-8 h-8 text-red-600" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 mb-2">Application Error</h2>
            <p className="text-slate-500 mb-6">{errorMessage}</p>
            <button 
              onClick={() => window.location.reload()}
              className="w-full flex items-center justify-center gap-2 bg-red-600 text-white py-3 rounded-xl font-bold hover:bg-red-700 transition-all"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Application
            </button>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}

// --- Types ---
interface Product {
  id: string;
  name: string;
  category: string;
  unit: string;
  pricePerUnit: number;
  currentStock: number;
  minStockThreshold: number;
  updatedAt: any;
}

interface Customer {
  id: string;
  name: string;
  phone: string;
  email?: string;
  totalSpent: number;
  lastVisit: any;
  notes?: string;
}

interface SaleItem {
  productId: string;
  productName: string;
  quantity: number; // Always in kg for stock calculation
  displayQuantity: number; // What user entered
  displayUnit: 'kg' | 'g';
  price: number; // Price per kg
  subtotal: number;
}

interface Sale {
  id: string;
  orderId?: string;
  customerId?: string;
  customerName?: string;
  items: SaleItem[];
  totalAmount: number;
  paymentMethod: string;
  timestamp: any;
}

interface InventoryLog {
  id: string;
  productId: string;
  productName?: string;
  type: 'IN' | 'OUT';
  quantity: number;
  reason: string;
  timestamp: any;
  staffId: string;
}

interface AppUser {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'STAFF';
}

interface Feedback {
  id: string;
  saleId: string;
  orderId?: string;
  customerId?: string;
  customerName?: string;
  rating: number;
  comment: string;
  timestamp: any;
}

// --- Components ---

const SidebarItem = ({ 
  icon: Icon, 
  label, 
  active, 
  onClick 
}: { 
  icon: any, 
  label: string, 
  active: boolean, 
  onClick: () => void 
}) => (
  <button
    onClick={onClick}
    className={cn(
      "flex items-center gap-3 w-full px-4 py-3 rounded-xl transition-all duration-200 group",
      active 
        ? "bg-red-600 text-white shadow-lg shadow-red-200" 
        : "text-slate-600 hover:bg-slate-100"
    )}
  >
    <Icon className={cn("w-5 h-5", active ? "text-white" : "text-slate-400 group-hover:text-red-600")} />
    <span className="font-medium">{label}</span>
  </button>
);

const Card = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={cn("bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden", className)}>
    {children}
  </div>
);

const Badge = ({ children, variant = 'default' }: { children: React.ReactNode, variant?: 'default' | 'warning' | 'danger' | 'success' }) => {
  const variants = {
    default: "bg-slate-100 text-slate-600",
    warning: "bg-amber-100 text-amber-600",
    danger: "bg-red-100 text-red-600",
    success: "bg-emerald-100 text-emerald-600",
  };
  return (
    <span className={cn("px-2 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider", variants[variant])}>
      {children}
    </span>
  );
};

// --- Main App ---

function FeatherBoneApp() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'dashboard' | 'inventory' | 'sales' | 'customers' | 'settings' | 'history' | 'feedback'>('dashboard');
  
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [inventoryLogs, setInventoryLogs] = useState<InventoryLog[]>([]);
  const [feedbacks, setFeedbacks] = useState<Feedback[]>([]);
  const [feedbackMode, setFeedbackMode] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('feedback');
  });
  const [showThankYou, setShowThankYou] = useState(false);

  useEffect(() => {
    if (showThankYou) {
      const timer = setTimeout(() => {
        try {
          window.close();
        } catch (e) {
          console.log("Could not close window automatically:", e);
        }
      }, 5000); // Wait 5 seconds so they can see the "Thank You" message
      return () => clearTimeout(timer);
    }
  }, [showThankYou]);

  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // --- New States for Modals ---
  const [isAddingCustomer, setIsAddingCustomer] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    name: '',
    phone: '',
    email: '',
    notes: ''
  });

  const [editingProduct, setEditingProduct] = useState<(Product & { stockUnit?: 'kg' | 'g' }) | null>(null);
  const [isEditingProduct, setIsEditingProduct] = useState(false);

  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [isEditingCustomer, setIsEditingCustomer] = useState(false);

  // --- Filter & Export State ---
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportFilters, setExportFilters] = useState({
    startDate: format(subDays(new Date(), 30), 'yyyy-MM-dd'),
    endDate: format(new Date(), 'yyyy-MM-dd'),
    customerId: 'All'
  });

  const [feedbackFilters, setFeedbackFilters] = useState({
    startDate: '',
    endDate: '',
    customerName: '',
    rating: 'All'
  });
  const [showFeedbackFilters, setShowFeedbackFilters] = useState(false);

  const [salesFilters, setSalesFilters] = useState({
    startDate: '',
    endDate: '',
    customerId: 'All',
    paymentMethod: 'All'
  });
  const [showSalesFilters, setShowSalesFilters] = useState(false);

  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    type?: 'danger' | 'info';
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  const [toast, setToast] = useState<{
    show: boolean;
    message: string;
    type: 'success' | 'error';
  }>({
    show: false,
    message: '',
    type: 'success'
  });

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => setToast(prev => ({ ...prev, show: false })), 3000);
  };

  const [selectedCategory, setSelectedCategory] = useState('All');

  // --- Auth & Data Fetching ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        // Check if user exists in Firestore
        const userDocRef = doc(db, 'users', firebaseUser.uid);
        try {
          const userDoc = await getDoc(userDocRef);
          if (userDoc.exists()) {
            setAppUser({ id: userDoc.id, ...userDoc.data() } as AppUser);
          } else {
            // Create default staff profile for first time login
            const isDefaultAdmin = firebaseUser.email?.toLowerCase() === "prasanthethiraj19@gmail.com";
            const newAppUser: AppUser = {
              id: firebaseUser.uid,
              name: firebaseUser.displayName || 'Staff',
              email: firebaseUser.email || '',
              role: isDefaultAdmin ? 'ADMIN' : 'STAFF'
            };
            await setDoc(userDocRef, newAppUser);
            setAppUser(newAppUser);
          }
        } catch (error) {
          console.error("Error fetching user profile:", error);
        }
      } else {
        setAppUser(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (!user || !appUser) return;

    const unsubProducts = onSnapshot(collection(db, 'products'), (snapshot) => {
      setProducts(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Product)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'products'));

    const unsubCustomers = onSnapshot(collection(db, 'customers'), (snapshot) => {
      setCustomers(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Customer)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'customers'));

    const unsubSales = onSnapshot(query(collection(db, 'sales'), orderBy('timestamp', 'desc'), limit(50)), (snapshot) => {
      setSales(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Sale)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'sales'));

    const unsubLogs = onSnapshot(query(collection(db, 'inventoryLogs'), orderBy('timestamp', 'desc'), limit(50)), (snapshot) => {
      setInventoryLogs(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryLog)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'inventoryLogs'));

    const unsubFeedback = onSnapshot(query(collection(db, 'feedback'), orderBy('timestamp', 'desc'), limit(50)), (snapshot) => {
      setFeedbacks(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Feedback)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'feedback'));

    return () => {
      unsubProducts();
      unsubCustomers();
      unsubSales();
      unsubLogs();
      unsubFeedback();
    };
  }, [user, appUser]);

  const handleLogin = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      console.error("Login failed:", error);
    }
  };

  const handleLogout = () => signOut(auth);

  const [searchQuery, setSearchQuery] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI'>('CASH');

  const todaySales = useMemo(() => {
    const today = new Date().toDateString();
    return sales.filter(s => {
      const date = safeToDate(s.timestamp);
      return date && date.toDateString() === today;
    });
  }, [sales]);

  const lowStockItems = useMemo(() => {
    return products.filter(p => p.currentStock <= p.minStockThreshold);
  }, [products]);

  const filteredProducts = useMemo(() => {
    return products.filter(p => 
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.category.toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [products, searchQuery]);

  const filteredSales = useMemo(() => {
    return sales.filter(s => {
      const matchesSearch = 
        (s.customerName || 'Guest').toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (s.orderId || '').toLowerCase().includes(searchQuery.toLowerCase());
      
      const date = safeToDate(s.timestamp);
      let matchesDate = true;
      if (date && salesFilters.startDate) {
        matchesDate = matchesDate && date >= startOfDay(new Date(salesFilters.startDate));
      }
      if (date && salesFilters.endDate) {
        matchesDate = matchesDate && date <= endOfDay(new Date(salesFilters.endDate));
      }

      const matchesCustomer = salesFilters.customerId === 'All' || s.customerId === salesFilters.customerId;
      const matchesPayment = salesFilters.paymentMethod === 'All' || s.paymentMethod === salesFilters.paymentMethod;

      return matchesSearch && matchesDate && matchesCustomer && matchesPayment;
    });
  }, [sales, searchQuery, salesFilters]);

  const filteredCustomers = useMemo(() => {
    return customers.filter(c => 
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.phone.includes(searchQuery) ||
      (c.email || '').toLowerCase().includes(searchQuery.toLowerCase())
    );
  }, [customers, searchQuery]);

  const filteredFeedbacks = useMemo(() => {
    return feedbacks.filter(f => {
      const matchesSearch = 
        (f.customerName || 'Anonymous').toLowerCase().includes(searchQuery.toLowerCase()) ||
        (f.comment || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
        f.saleId.toLowerCase().includes(searchQuery.toLowerCase());
      
      const matchesRating = feedbackFilters.rating === 'All' || f.rating === parseInt(feedbackFilters.rating);
      
      const date = safeToDate(f.timestamp);
      let matchesDate = true;
      if (date && feedbackFilters.startDate) {
        matchesDate = matchesDate && date >= startOfDay(new Date(feedbackFilters.startDate));
      }
      if (date && feedbackFilters.endDate) {
        matchesDate = matchesDate && date <= endOfDay(new Date(feedbackFilters.endDate));
      }

      const matchesCustomer = !feedbackFilters.customerName || 
        (f.customerName || '').toLowerCase().includes(feedbackFilters.customerName.toLowerCase());

      return matchesSearch && matchesRating && matchesDate && matchesCustomer;
    });
  }, [feedbacks, searchQuery, feedbackFilters]);

  // --- POS Logic ---
  const [cart, setCart] = useState<SaleItem[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<string | null>(null);

  useEffect(() => {
    console.log("Cart updated:", cart);
  }, [cart]);

  const addToCart = (product: Product, amount: number = 1, unit: 'kg' | 'g' = 'kg') => {
    console.log("Adding to cart:", product, amount, unit);
    if (!product || !product.id) {
      console.error("Cannot add product to cart: Invalid product", product);
      return;
    }
    const amountInKg = unit === 'kg' ? amount : amount / 1000;
    
    setCart(prev => {
      const existing = prev.find(item => item.productId === product.id);
      if (existing) {
        const totalKg = existing.quantity + amountInKg;
        const newDisplayQty = existing.displayUnit === 'kg' ? totalKg : totalKg * 1000;
        return prev.map(item => {
          if (item.productId === product.id) {
            const qtyInKg = existing.displayUnit === 'kg' ? newDisplayQty : newDisplayQty / 1000;
            return {
              ...item,
              displayQuantity: newDisplayQty,
              displayUnit: existing.displayUnit,
              quantity: qtyInKg,
              subtotal: qtyInKg * item.price
            };
          }
          return item;
        });
      } else {
        return [...prev, {
          productId: product.id,
          productName: product.name,
          quantity: amountInKg,
          displayQuantity: amount,
          displayUnit: unit,
          price: product.pricePerUnit,
          subtotal: amountInKg * product.pricePerUnit
        }];
      }
    });
  };

  const updateCartItemQuantity = (productId: string, val: number, unit: 'kg' | 'g') => {
    setCart(prev => prev.map(item => {
      if (item.productId === productId) {
        const qtyInKg = unit === 'kg' ? val : val / 1000;
        return {
          ...item,
          displayQuantity: val,
          displayUnit: unit,
          quantity: qtyInKg,
          subtotal: qtyInKg * item.price
        };
      }
      return item;
    }));
  };

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.productId !== productId));
  };

  const cancelOrder = () => {
    if (cart.length === 0) return;
    setConfirmDialog({
      isOpen: true,
      title: 'Cancel Order',
      message: 'Are you sure you want to cancel this order? All items in the cart will be removed.',
      type: 'danger',
      onConfirm: () => {
        setCart([]);
        setSelectedCustomer(null);
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
      }
    });
  };

  const voidSale = async (sale: Sale) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Void Sale',
      message: 'Are you sure you want to void this sale? This will restore stock levels and record a reversal.',
      type: 'danger',
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
        try {
          // 1. Restore Stock
          for (const item of sale.items) {
            const productRef = doc(db, 'products', item.productId);
            await updateDoc(productRef, {
              currentStock: increment(item.quantity),
              updatedAt: serverTimestamp()
            });

            await addDoc(collection(db, 'inventoryLogs'), {
              productId: item.productId,
              productName: item.productName,
              type: 'IN',
              quantity: item.quantity,
              reason: 'VOID_SALE',
              timestamp: serverTimestamp(),
              staffId: user?.uid
            });
          }

          // 2. Update Customer Stats if applicable
          if (sale.customerId) {
            const customerRef = doc(db, 'customers', sale.customerId);
            await updateDoc(customerRef, {
              totalSpent: increment(-sale.totalAmount)
            });
          }

          // 3. Delete Sale Record
          await deleteDoc(doc(db, 'sales', sale.id));
          showToast("Sale voided successfully. Stock has been restored.");
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, 'sales/products/customers');
        }
      }
    });
  };

  const generateWhatsAppLink = (sale: Sale) => {
    const customer = customers.find(c => c.id === sale.customerId);
    if (!customer?.phone) return null;

    const itemsText = sale.items.map(i => `• ${i.productName}: ${i.displayQuantity}${i.displayUnit}`).join('\n');
    const feedbackUrl = `${window.location.origin}${window.location.pathname}?feedback=${sale.id}&oid=${sale.orderId || ''}&cname=${encodeURIComponent(sale.customerName || 'Guest')}`;
    
    const saleDate = safeToDate(sale.timestamp) || new Date();
    
    const message = `*🥩 Feather Bone Order Receipt*\n\n` +
      `*Order ID:* ${sale.orderId || sale.id.slice(-6).toUpperCase()}\n` +
      `*Date:* ${format(saleDate, 'dd MMM yyyy, hh:mm a')}\n\n` +
      `*Items:*\n${itemsText}\n\n` +
      `*Total Amount: ₹${sale.totalAmount.toFixed(2)}*\n\n` +
      `Thank you for shopping with us! 🙏\n\n` +
      `Please share your feedback here: ${feedbackUrl}`;

    return `https://wa.me/${customer.phone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`;
  };

  const completeSale = async () => {
    if (cart.length === 0) return;
    
    const totalAmount = cart.reduce((sum, item) => sum + item.subtotal, 0);
    const orderId = `FB-${Date.now().toString().slice(-6)}-${Math.random().toString(36).substring(2, 5).toUpperCase()}`;
    
    const saleData = {
      orderId,
      customerId: selectedCustomer || null,
      customerName: selectedCustomer ? customers.find(c => c.id === selectedCustomer)?.name : 'Guest',
      items: cart,
      totalAmount,
      paymentMethod,
      timestamp: serverTimestamp()
    };

    try {
      // 1. Create Sale Record
      const saleRef = await addDoc(collection(db, 'sales'), saleData);

      // 2. Prepare all updates for parallel execution
      const updates: Promise<any>[] = [];

      // Update Product Stock & Create Logs
      for (const item of cart) {
        const productRef = doc(db, 'products', item.productId);
        updates.push(updateDoc(productRef, {
          currentStock: increment(-item.quantity),
          updatedAt: serverTimestamp()
        }));

        updates.push(addDoc(collection(db, 'inventoryLogs'), {
          productId: item.productId,
          productName: item.productName,
          type: 'OUT',
          quantity: item.quantity,
          reason: 'SALE',
          timestamp: serverTimestamp(),
          staffId: user?.uid
        }));
      }

      // Update Customer Stats
      if (selectedCustomer) {
        const customerRef = doc(db, 'customers', selectedCustomer);
        updates.push(updateDoc(customerRef, {
          totalSpent: increment(totalAmount),
          lastVisit: serverTimestamp()
        }));
      }

      // Execute all updates in parallel for speed
      await Promise.all(updates);

      setCart([]);
      setSelectedCustomer(null);
      
      const customer = selectedCustomer ? customers.find(c => c.id === selectedCustomer) : null;
      if (customer?.phone) {
        setConfirmDialog({
          isOpen: true,
          title: 'Sale Completed!',
          message: `Would you like to send a WhatsApp receipt to ${customer.name}?`,
          type: 'info',
          onConfirm: () => {
            const link = generateWhatsAppLink({ id: saleRef.id, ...saleData } as Sale);
            if (link) window.open(link, '_blank');
            setConfirmDialog(prev => ({ ...prev, isOpen: false }));
          }
        });
      } else {
        showToast("Sale completed successfully!");
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'sales/products/customers');
    }
  };

  const submitFeedback = async () => {
    if (!feedbackMode || rating === 0) return;
    setSubmitting(true);
    try {
      const params = new URLSearchParams(window.location.search);
      const urlCustomerName = params.get('cname') || 'Anonymous';
      const urlOrderId = params.get('oid') || feedbackMode.slice(-6).toUpperCase();
      
      const sale = sales.find(s => s.id === feedbackMode);
      await addDoc(collection(db, 'feedback'), {
        saleId: feedbackMode,
        orderId: sale?.orderId || urlOrderId,
        customerId: sale?.customerId || null,
        customerName: sale?.customerName || urlCustomerName,
        rating,
        comment,
        timestamp: serverTimestamp()
      });
      showToast("Thank you for your feedback!");
      setFeedbackMode(null);
      setShowThankYou(true);
      setRating(0);
      setComment('');
      window.history.replaceState({}, document.title, window.location.pathname);
    } catch (error) {
      console.error("Feedback submission failed:", error);
      showToast("Failed to submit feedback. Please try again.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // --- Inventory Management Logic ---
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [newProduct, setNewProduct] = useState({
    name: '',
    category: 'Beef',
    unit: 'kg',
    pricePerUnit: 0,
    currentStock: 0,
    minStockThreshold: 5,
    stockUnit: 'kg' as 'kg' | 'g'
  });

  const handleAddProduct = async () => {
    try {
      const stockInKg = newProduct.stockUnit === 'kg' ? newProduct.currentStock : newProduct.currentStock / 1000;
      await addDoc(collection(db, 'products'), {
        name: newProduct.name,
        category: newProduct.category,
        unit: newProduct.unit,
        pricePerUnit: newProduct.pricePerUnit,
        currentStock: stockInKg,
        minStockThreshold: newProduct.minStockThreshold,
        updatedAt: serverTimestamp()
      });
      setIsAddingProduct(false);
      setNewProduct({
        name: '',
        category: 'Beef',
        unit: 'kg',
        pricePerUnit: 0,
        currentStock: 0,
        minStockThreshold: 5,
        stockUnit: 'kg'
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'products');
    }
  };

  const handleUpdateProduct = async () => {
    if (!editingProduct) return;
    try {
      const productRef = doc(db, 'products', editingProduct.id);
      const stockInKg = editingProduct.stockUnit === 'g' ? editingProduct.currentStock / 1000 : editingProduct.currentStock;
      
      await updateDoc(productRef, {
        name: editingProduct.name,
        category: editingProduct.category,
        unit: editingProduct.unit,
        pricePerUnit: editingProduct.pricePerUnit,
        currentStock: stockInKg,
        minStockThreshold: editingProduct.minStockThreshold,
        updatedAt: serverTimestamp()
      });
      setIsEditingProduct(false);
      setEditingProduct(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'products');
    }
  };

  const handleAddCustomer = async () => {
    try {
      await addDoc(collection(db, 'customers'), {
        ...newCustomer,
        totalSpent: 0,
        lastVisit: null,
        createdAt: serverTimestamp()
      });
      setIsAddingCustomer(false);
      setNewCustomer({ name: '', phone: '', email: '', notes: '' });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'customers');
    }
  };

  const handleUpdateCustomer = async () => {
    if (!editingCustomer) return;
    try {
      const customerRef = doc(db, 'customers', editingCustomer.id);
      const { id, ...updateData } = editingCustomer;
      await updateDoc(customerRef, {
        ...updateData,
        updatedAt: serverTimestamp()
      });
      setIsEditingCustomer(false);
      setEditingCustomer(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, 'customers');
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Delete Product',
      message: 'Are you sure you want to delete this product? This will not affect past sales records.',
      type: 'danger',
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
        try {
          await deleteDoc(doc(db, 'products', productId));
          showToast("Product deleted successfully");
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'products');
        }
      }
    });
  };

  const handleDeleteCustomer = async (customerId: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Delete Customer',
      message: 'Are you sure you want to delete this customer?',
      type: 'danger',
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
        try {
          await deleteDoc(doc(db, 'customers', customerId));
          showToast("Customer deleted successfully");
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'customers');
        }
      }
    });
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    setConfirmDialog({
      isOpen: true,
      title: 'Delete Feedback',
      message: 'Are you sure you want to delete this feedback entry?',
      type: 'danger',
      onConfirm: async () => {
        setConfirmDialog(prev => ({ ...prev, isOpen: false }));
        try {
          await deleteDoc(doc(db, 'feedback', feedbackId));
          showToast("Feedback deleted successfully");
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, 'feedback');
        }
      }
    });
  };

  const handleExportSales = (formatType: 'pdf' | 'excel') => {
    const start = startOfDay(new Date(exportFilters.startDate));
    const end = endOfDay(new Date(exportFilters.endDate));

    const exportData = sales.filter(s => {
      const date = safeToDate(s.timestamp);
      const matchesDate = date && isWithinInterval(date, { start, end });
      const matchesCustomer = exportFilters.customerId === 'All' || s.customerId === exportFilters.customerId;
      return matchesDate && matchesCustomer;
    });

    if (exportData.length === 0) {
      showToast("No data found for the selected filters", "error");
      return;
    }

    if (formatType === 'pdf') {
      const doc = new jsPDF();
      doc.text("FeatherBone CRM - Sales Report", 14, 15);
      doc.setFontSize(10);
      doc.text(`Period: ${exportFilters.startDate} to ${exportFilters.endDate}`, 14, 22);
      
      const tableData = exportData.map(s => [
        s.orderId || s.id.slice(-6).toUpperCase(),
        s.customerName || 'Guest',
        s.items.map(i => `${i.productName} (${i.displayQuantity}${i.displayUnit})`).join(', '),
        `Rs. ${s.totalAmount.toFixed(2)}`,
        s.paymentMethod || 'N/A',
        format(safeToDate(s.timestamp)!, 'MMM d, yyyy HH:mm')
      ]);

      (doc as any).autoTable({
        head: [['Order ID', 'Customer', 'Items', 'Total', 'Payment', 'Date']],
        body: tableData,
        startY: 30,
      });

      doc.save(`Sales_Report_${exportFilters.startDate}_to_${exportFilters.endDate}.pdf`);
    } else {
      const worksheetData = exportData.map(s => ({
        'Order ID': s.orderId || s.id.slice(-6).toUpperCase(),
        'Customer': s.customerName || 'Guest',
        'Items': s.items.map(i => `${i.productName} (${i.displayQuantity}${i.displayUnit})`).join(', '),
        'Total Amount': s.totalAmount,
        'Payment Method': s.paymentMethod || 'N/A',
        'Date': format(safeToDate(s.timestamp)!, 'MMM d, yyyy HH:mm')
      }));

      const worksheet = XLSX.utils.json_to_sheet(worksheetData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Sales");
      XLSX.writeFile(workbook, `Sales_Report_${exportFilters.startDate}_to_${exportFilters.endDate}.xlsx`);
    }
    setIsExportModalOpen(false);
    showToast("Report exported successfully");
  };

  // --- Render Helpers ---
  if (showThankYou) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-md w-full bg-white rounded-3xl shadow-2xl p-8 text-center"
        >
          <div className="w-20 h-20 bg-emerald-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 className="w-10 h-10 text-emerald-600" />
          </div>
          <h1 className="text-3xl font-bold text-slate-900 mb-4">Thank You!</h1>
          <p className="text-slate-500 mb-8">Your feedback has been submitted successfully. We appreciate your time and help in making FeatherBone better!</p>
          <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
            <p className="text-sm text-slate-600 font-medium italic">You can now safely close this window.</p>
          </div>
        </motion.div>
      </div>
    );
  }

  if (feedbackMode) {
    const params = new URLSearchParams(window.location.search);
    const displayOrderId = params.get('oid') || feedbackMode.slice(-6).toUpperCase();
    const displayCustomerName = params.get('cname') || 'Valued Customer';

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <Card className="w-full max-w-lg p-8 space-y-8">
          <div className="text-center">
            <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6">
              <Star className="w-10 h-10 text-red-600" />
            </div>
            <h1 className="text-2xl font-black text-slate-900">FeatherBone Feedback</h1>
            <p className="text-slate-500 mt-2">Hello {displayCustomerName}, how was your experience with Order #{displayOrderId}?</p>
          </div>

          <div className="space-y-6">
            <div className="flex justify-center gap-4">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  onClick={() => setRating(star)}
                  className="transition-transform active:scale-90"
                >
                  <Star 
                    className={cn(
                      "w-10 h-10 transition-colors",
                      star <= rating ? "text-amber-400 fill-amber-400" : "text-slate-200"
                    )} 
                  />
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider">Your Comments</label>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Tell us what you liked or how we can improve..."
                className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20 h-32 resize-none"
              />
            </div>

            <button
              onClick={submitFeedback}
              disabled={rating === 0 || submitting}
              className="w-full bg-red-600 text-white py-5 rounded-2xl font-bold hover:bg-red-700 transition-all shadow-xl shadow-red-200 text-lg disabled:opacity-50 disabled:scale-100"
            >
              {submitting ? 'Submitting...' : 'Submit Feedback'}
            </button>
          </div>
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <motion.div 
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
          className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full"
        />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-4">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md bg-white p-8 rounded-3xl shadow-xl border border-slate-100 text-center"
        >
          <div className="w-20 h-20 bg-red-100 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Beef className="w-10 h-10 text-red-600" />
          </div>
          <h1 className="text-3xl font-bold text-slate-900 mb-2">FeatherBone CRM</h1>
          <p className="text-slate-500 mb-8">Manage your inventory, sales, and customers in one place.</p>
          <button
            onClick={handleLogin}
            className="w-full flex items-center justify-center gap-3 bg-red-600 text-white py-4 rounded-2xl font-bold hover:bg-red-700 transition-colors shadow-lg shadow-red-200"
          >
            <UserIcon className="w-5 h-5" />
            Sign in with Google
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar */}
      <aside className="w-72 bg-white border-r border-slate-200 flex flex-col p-6 sticky top-0 h-screen">
        <div className="flex items-center gap-3 mb-10 px-2">
          <div className="w-10 h-10 bg-red-600 rounded-xl flex items-center justify-center">
            <Beef className="w-6 h-6 text-white" />
          </div>
          <div>
            <h2 className="font-bold text-slate-900 leading-tight">FeatherBone CRM</h2>
            <p className="text-xs text-slate-400 font-medium uppercase tracking-wider">CRM System</p>
          </div>
        </div>

        <nav className="flex-1 space-y-2">
          <SidebarItem 
            icon={LayoutDashboard} 
            label="Dashboard" 
            active={activeTab === 'dashboard'} 
            onClick={() => setActiveTab('dashboard')} 
          />
          <SidebarItem 
            icon={ShoppingCart} 
            label="Point of Sale" 
            active={activeTab === 'sales'} 
            onClick={() => setActiveTab('sales')} 
          />
          <SidebarItem 
            icon={History} 
            label="Sales History" 
            active={activeTab === 'history'} 
            onClick={() => setActiveTab('history')} 
          />
          <SidebarItem 
            icon={Package} 
            label="Inventory" 
            active={activeTab === 'inventory'} 
            onClick={() => setActiveTab('inventory')} 
          />
          <SidebarItem 
            icon={Users} 
            label="Customers" 
            active={activeTab === 'customers'} 
            onClick={() => setActiveTab('customers')} 
          />
          <SidebarItem 
            icon={MessageSquare} 
            label="Feedback" 
            active={activeTab === 'feedback'} 
            onClick={() => setActiveTab('feedback')} 
          />
        </nav>

        <div className="mt-auto pt-6 border-t border-slate-100">
          <div className="flex items-center gap-3 mb-6 px-2">
            <img 
              src={user.photoURL || `https://ui-avatars.com/api/?name=${user.displayName}`} 
              className="w-10 h-10 rounded-full border-2 border-slate-100"
              alt="User"
            />
            <div className="overflow-hidden">
              <p className="text-sm font-bold text-slate-900 truncate">{user.displayName}</p>
              <p className="text-xs text-slate-400 font-medium uppercase">{appUser?.role}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 w-full px-4 py-3 rounded-xl text-slate-500 hover:bg-red-50 hover:text-red-600 transition-all"
          >
            <LogOut className="w-5 h-5" />
            <span className="font-medium">Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-8 overflow-y-auto">
        <header className="flex justify-between items-center mb-8">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 capitalize">{activeTab}</h1>
            <p className="text-slate-500 text-sm">Welcome back, {user.displayName?.split(' ')[0]}</p>
          </div>
          <div className="flex gap-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input 
                type="text" 
                placeholder="Search anything..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all"
              />
            </div>
          </div>
        </header>

        {/* Tab Content */}
        <AnimatePresence mode="wait">
          {activeTab === 'dashboard' && (
            <motion.div
              key="dashboard"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-8"
            >
              {/* Stats Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <Card className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <div className="p-3 bg-red-50 rounded-xl">
                      <IndianRupee className="w-6 h-6 text-red-600" />
                    </div>
                    <Badge variant="success">+12%</Badge>
                  </div>
                  <p className="text-slate-500 text-sm font-medium">Today's Sales</p>
                  <h3 className="text-2xl font-bold text-slate-900 mt-1">
                    ₹{todaySales.reduce((sum, s) => sum + s.totalAmount, 0).toFixed(2)}
                  </h3>
                </Card>
                <Card className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <div className="p-3 bg-blue-50 rounded-xl">
                      <ShoppingCart className="w-6 h-6 text-blue-600" />
                    </div>
                    <Badge>Total</Badge>
                  </div>
                  <p className="text-slate-500 text-sm font-medium">Orders Today</p>
                  <h3 className="text-2xl font-bold text-slate-900 mt-1">
                    {todaySales.length}
                  </h3>
                </Card>
                <Card className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <div className="p-3 bg-amber-50 rounded-xl">
                      <AlertTriangle className="w-6 h-6 text-amber-600" />
                    </div>
                    <Badge variant="warning">Alert</Badge>
                  </div>
                  <p className="text-slate-500 text-sm font-medium">Low Stock Items</p>
                  <h3 className="text-2xl font-bold text-slate-900 mt-1">
                    {lowStockItems.length}
                  </h3>
                </Card>
                <Card className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <div className="p-3 bg-emerald-50 rounded-xl">
                      <Users className="w-6 h-6 text-emerald-600" />
                    </div>
                    <Badge variant="success">New</Badge>
                  </div>
                  <p className="text-slate-500 text-sm font-medium">Total Customers</p>
                  <h3 className="text-2xl font-bold text-slate-900 mt-1">{customers.length}</h3>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Recent Sales */}
                <Card className="lg:col-span-2">
                  <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                    <h2 className="font-bold text-slate-900">Recent Transactions</h2>
                    <button className="text-red-600 text-sm font-bold hover:underline">View All</button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr className="bg-slate-50/50">
                          <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Customer</th>
                          <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Amount</th>
                          <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Status</th>
                          <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sales.filter(s => 
                          (s.customerName || 'Guest').toLowerCase().includes(searchQuery.toLowerCase()) ||
                          s.id.toLowerCase().includes(searchQuery.toLowerCase())
                        ).slice(0, 5).map(sale => (
                          <tr key={sale.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 bg-slate-100 rounded-full flex items-center justify-center text-xs font-bold text-slate-600">
                                  {sale.customerName?.[0] || 'G'}
                                </div>
                                <span className="font-medium text-slate-900">{sale.customerName}</span>
                              </div>
                            </td>
                            <td className="px-6 py-4 font-bold text-slate-900">₹{sale.totalAmount.toFixed(2)}</td>
                            <td className="px-6 py-4">
                              <Badge variant="success">Paid</Badge>
                            </td>
                            <td className="px-6 py-4 text-slate-500 text-sm">
                              {safeToDate(sale.timestamp) ? format(safeToDate(sale.timestamp)!, 'MMM d, HH:mm') : 'Pending'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>

                {/* Low Stock Alerts */}
                <Card>
                  <div className="p-6 border-b border-slate-100">
                    <h2 className="font-bold text-slate-900">Stock Alerts</h2>
                  </div>
                  <div className="p-6 space-y-4">
                    {products.filter(p => p.currentStock <= p.minStockThreshold).map(product => (
                      <div key={product.id} className="flex items-center justify-between p-3 bg-red-50 rounded-xl border border-red-100">
                        <div className="flex items-center gap-3">
                          <div className="p-2 bg-white rounded-lg">
                            <AlertTriangle className="w-4 h-4 text-red-600" />
                          </div>
                          <div>
                            <p className="text-sm font-bold text-slate-900">{product.name}</p>
                            <p className="text-xs text-red-600 font-medium">Only {product.currentStock} {product.unit} left</p>
                          </div>
                        </div>
                        <button 
                          onClick={() => setActiveTab('inventory')}
                          className="p-2 hover:bg-red-100 rounded-lg transition-colors"
                        >
                          <ChevronRight className="w-4 h-4 text-red-600" />
                        </button>
                      </div>
                    ))}
                    {products.filter(p => p.currentStock <= p.minStockThreshold).length === 0 && (
                      <div className="text-center py-8">
                        <Package className="w-12 h-12 text-slate-200 mx-auto mb-3" />
                        <p className="text-slate-400 text-sm">All stock levels are healthy</p>
                      </div>
                    )}
                  </div>
                </Card>
              </div>
            </motion.div>
          )}

          {activeTab === 'sales' && (
            <motion.div
              key="sales"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="grid grid-cols-1 lg:grid-cols-12 gap-8"
            >
              {/* Product Selection */}
              <div className="lg:col-span-6 space-y-6">
                <Card className="p-6">
                  <div className="flex justify-between items-center mb-6">
                    <h2 className="font-bold text-slate-900">Select Products</h2>
                    <div className="flex gap-2">
                      {['All', 'Beef', 'Poultry', 'Pork', 'Lamb'].map(cat => (
                        <button 
                          key={cat} 
                          onClick={() => setSelectedCategory(cat)}
                          className={cn(
                            "px-3 py-1 rounded-lg text-xs font-bold transition-all",
                            selectedCategory === cat 
                              ? "bg-red-600 text-white" 
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          )}
                        >
                          {cat}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {products.filter(p => {
                      const matchesSearch = p.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                                          p.category.toLowerCase().includes(searchQuery.toLowerCase());
                      const matchesCategory = selectedCategory === 'All' || p.category === selectedCategory;
                      return matchesSearch && matchesCategory;
                    }).map(product => (
                      <div
                        key={product.id}
                        onClick={() => product.currentStock > 0 && addToCart(product)}
                        className={cn(
                          "p-4 rounded-2xl border border-slate-100 text-left transition-all hover:shadow-md group relative overflow-hidden",
                          product.currentStock <= 0 ? "opacity-50 cursor-not-allowed bg-slate-50" : "bg-white active:scale-95 cursor-pointer"
                        )}
                        role="button"
                        tabIndex={product.currentStock > 0 ? 0 : -1}
                      >
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-xs font-bold text-slate-400 uppercase">{product.category}</span>
                          <Badge variant={product.currentStock <= product.minStockThreshold ? 'warning' : 'default'}>
                            {product.currentStock} {product.unit}
                          </Badge>
                        </div>
                        <h4 className="font-bold text-slate-900 mb-1">{product.name}</h4>
                        <p className="text-red-600 font-bold">₹{product.pricePerUnit.toFixed(2)} / {product.unit}</p>
                        
                        <div className="mt-4 space-y-3">
                          <div className="flex gap-1">
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                addToCart(product, 1, 'kg');
                              }}
                              className="flex-1 bg-red-50 text-red-600 py-1.5 rounded-lg text-[10px] font-bold hover:bg-red-600 hover:text-white transition-all"
                            >
                              +1kg
                            </button>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                addToCart(product, 500, 'g');
                              }}
                              className="flex-1 bg-slate-50 text-slate-600 py-1.5 rounded-lg text-[10px] font-bold hover:bg-slate-200 transition-all"
                            >
                              +500g
                            </button>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                addToCart(product, 250, 'g');
                              }}
                              className="flex-1 bg-slate-50 text-slate-600 py-1.5 rounded-lg text-[10px] font-bold hover:bg-slate-200 transition-all"
                            >
                              +250g
                            </button>
                          </div>

                          <div className="flex items-center gap-2 pt-2 border-t border-slate-50">
                            <input 
                              type="number" 
                              placeholder="Qty"
                              onClick={(e) => e.stopPropagation()}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const val = parseFloat((e.target as HTMLInputElement).value);
                                  if (val > 0) {
                                    const unit = (e.currentTarget.nextSibling as HTMLSelectElement).value as 'kg' | 'g';
                                    addToCart(product, val, unit);
                                    (e.target as HTMLInputElement).value = '';
                                  }
                                }
                              }}
                              className="w-16 px-2 py-1 bg-slate-50 border border-slate-100 rounded text-[10px] font-bold focus:outline-none focus:ring-1 focus:ring-red-500"
                            />
                            <select 
                              onClick={(e) => e.stopPropagation()}
                              className="bg-transparent text-[10px] font-bold text-slate-400 uppercase"
                            >
                              <option value="g">g</option>
                              <option value="kg">kg</option>
                            </select>
                            <button 
                              onClick={(e) => {
                                e.stopPropagation();
                                const input = e.currentTarget.previousSibling?.previousSibling as HTMLInputElement;
                                const val = parseFloat(input.value);
                                if (val > 0) {
                                  const unit = (e.currentTarget.previousSibling as HTMLSelectElement).value as 'kg' | 'g';
                                  addToCart(product, val, unit);
                                  input.value = '';
                                }
                              }}
                              className="p-1 bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity">
                          <div className="bg-red-600 text-white p-1 rounded-lg">
                            <Plus className="w-3 h-3" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>

              {/* Cart / Checkout */}
              <div className="lg:col-span-6 space-y-6">
                <Card className="p-6 flex flex-col min-h-[600px] h-[calc(100vh-180px)]">
                  <h2 className="text-lg font-bold text-slate-900 mb-6 flex items-center gap-2">
                    <ShoppingCart className="w-5 h-5 text-red-600" />
                    Current Order
                  </h2>
                  
                  <div className="mb-6">
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Customer</label>
                    <select 
                      value={selectedCustomer || ''} 
                      onChange={(e) => setSelectedCustomer(e.target.value || null)}
                      className="w-full p-3 bg-slate-50 border border-slate-100 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    >
                      <option value="">Guest Customer</option>
                      {customers.map(c => (
                        <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex-1 overflow-y-auto overflow-x-hidden space-y-4 mb-6 pr-2 custom-scrollbar">
                    {cart.map(item => (
                      <div key={item.productId} className="flex flex-col gap-4 bg-slate-50 p-4 rounded-2xl border border-slate-100 shadow-sm hover:shadow-md transition-all">
                        <div className="flex justify-between items-start gap-2">
                          <p className="text-base font-bold text-slate-900 leading-tight">{item.productName}</p>
                          <button 
                            onClick={() => removeFromCart(item.productId)}
                            className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all flex-shrink-0"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                        
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden focus-within:border-red-500/30 transition-all">
                            <input 
                              type="number" 
                              value={item.displayQuantity}
                              onChange={(e) => updateCartItemQuantity(item.productId, parseFloat(e.target.value) || 0, item.displayUnit)}
                              className="w-20 px-3 py-2 text-base font-bold text-slate-900 focus:outline-none"
                            />
                            <select 
                              value={item.displayUnit}
                              onChange={(e) => updateCartItemQuantity(item.productId, item.displayQuantity, e.target.value as 'kg' | 'g')}
                              className="bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600 uppercase border-l border-slate-200 focus:outline-none cursor-pointer hover:bg-slate-100 transition-colors"
                            >
                              <option value="kg">kg</option>
                              <option value="g">g</option>
                            </select>
                          </div>

                          <div className="text-right">
                            <p className="text-lg font-bold text-red-600">₹{item.subtotal.toFixed(2)}</p>
                            <p className="text-[10px] font-medium text-slate-400">@ ₹{item.price.toFixed(2)}/kg</p>
                          </div>
                        </div>
                      </div>
                    ))}
                    {cart.length === 0 && (
                      <div className="text-center py-12">
                        <ShoppingCart className="w-12 h-12 text-slate-100 mx-auto mb-3" />
                        <p className="text-slate-400 text-sm">Your cart is empty</p>
                      </div>
                    )}
                  </div>

                  <div className="pt-6 border-t border-slate-100 space-y-4">
                    <div className="space-y-2">
                      <label className="block text-xs font-bold text-slate-400 uppercase">Payment Method</label>
                      <div className="flex gap-2">
                        <button 
                          onClick={() => setPaymentMethod('CASH')}
                          className={cn(
                            "flex-1 py-3 rounded-xl font-bold text-sm transition-all border",
                            paymentMethod === 'CASH' 
                              ? "bg-red-600 text-white border-red-600 shadow-md" 
                              : "bg-white text-slate-600 border-slate-100 hover:bg-slate-50"
                          )}
                        >
                          CASH
                        </button>
                        <button 
                          onClick={() => setPaymentMethod('UPI')}
                          className={cn(
                            "flex-1 py-3 rounded-xl font-bold text-sm transition-all border",
                            paymentMethod === 'UPI' 
                              ? "bg-red-600 text-white border-red-600 shadow-md" 
                              : "bg-white text-slate-600 border-slate-100 hover:bg-slate-50"
                          )}
                        >
                          UPI
                        </button>
                      </div>
                    </div>

                    <div className="flex justify-between items-center">
                      <span className="text-slate-500 font-medium">Subtotal</span>
                      <span className="font-bold text-slate-900">₹{cart.reduce((sum, i) => sum + i.subtotal, 0).toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between items-center text-lg">
                      <span className="font-bold text-slate-900">Total</span>
                      <span className="font-black text-red-600">₹{cart.reduce((sum, i) => sum + i.subtotal, 0).toFixed(2)}</span>
                    </div>
                    <div className="flex gap-3">
                      <button
                        onClick={cancelOrder}
                        disabled={cart.length === 0}
                        className={cn(
                          "flex-1 py-4 rounded-2xl font-bold transition-all active:scale-95",
                          cart.length === 0 
                            ? "bg-slate-100 text-slate-400 cursor-not-allowed opacity-50" 
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                        )}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={completeSale}
                        disabled={cart.length === 0}
                        className={cn(
                          "flex-[2] py-4 rounded-2xl font-bold transition-all active:scale-95 shadow-lg",
                          cart.length === 0
                            ? "bg-slate-200 text-slate-400 cursor-not-allowed opacity-50 shadow-none"
                            : "bg-red-600 text-white hover:bg-red-700 shadow-red-200"
                        )}
                      >
                        Complete Order
                      </button>
                    </div>
                  </div>
                </Card>
              </div>
            </motion.div>
          )}

          {activeTab === 'history' && (
            <motion.div
              key="history"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <Card>
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h2 className="font-bold text-slate-900">Sales History</h2>
                  <div className="flex gap-2">
                    <button 
                      onClick={() => setShowSalesFilters(!showSalesFilters)}
                      className={cn(
                        "flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all",
                        showSalesFilters ? "bg-red-600 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                      )}
                    >
                      <Filter className="w-4 h-4" />
                      {showSalesFilters ? 'Hide Filters' : 'Filter'}
                    </button>
                    <button 
                      onClick={() => setIsExportModalOpen(true)}
                      className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-50 transition-all"
                    >
                      <Download className="w-4 h-4" />
                      Export
                    </button>
                  </div>
                </div>

                <AnimatePresence>
                  {showSalesFilters && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden border-b border-slate-100"
                    >
                      <div className="p-6 bg-slate-50/50 grid grid-cols-1 md:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Start Date</label>
                          <input 
                            type="date" 
                            value={salesFilters.startDate}
                            onChange={(e) => setSalesFilters(prev => ({ ...prev, startDate: e.target.value }))}
                            className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">End Date</label>
                          <input 
                            type="date" 
                            value={salesFilters.endDate}
                            onChange={(e) => setSalesFilters(prev => ({ ...prev, endDate: e.target.value }))}
                            className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Customer</label>
                          <select 
                            value={salesFilters.customerId}
                            onChange={(e) => setSalesFilters(prev => ({ ...prev, customerId: e.target.value }))}
                            className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          >
                            <option value="All">All Customers</option>
                            {customers.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Payment Method</label>
                          <select 
                            value={salesFilters.paymentMethod}
                            onChange={(e) => setSalesFilters(prev => ({ ...prev, paymentMethod: e.target.value }))}
                            className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          >
                            <option value="All">All Methods</option>
                            <option value="CASH">Cash</option>
                            <option value="UPI">UPI</option>
                          </select>
                        </div>
                        <div className="md:col-span-4 flex justify-end">
                          <button 
                            onClick={() => setSalesFilters({ startDate: '', endDate: '', customerId: 'All', paymentMethod: 'All' })}
                            className="text-xs font-bold text-red-600 hover:text-red-700"
                          >
                            Reset Filters
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-50/50">
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Order ID</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Customer</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Items</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Total</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Date</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSales.map(sale => (
                        <tr key={sale.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-4 font-mono text-xs text-slate-400">#{sale.orderId || sale.id.slice(-6).toUpperCase()}</td>
                          <td className="px-6 py-4">
                            <span className="font-bold text-slate-900">{sale.customerName || 'Guest'}</span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-wrap gap-1">
                              {sale.items.map((item, idx) => (
                                <span key={idx} className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-[10px] font-bold">
                                  {item.productName} ({item.displayQuantity}{item.displayUnit})
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="px-6 py-4 font-bold text-slate-900">₹{sale.totalAmount.toFixed(2)}</td>
                          <td className="px-6 py-4 text-slate-500 text-sm">
                            {safeToDate(sale.timestamp) ? format(safeToDate(sale.timestamp)!, 'MMM d, HH:mm') : 'N/A'}
                          </td>
                          <td className="px-6 py-4 text-right">
                            <div className="flex justify-end gap-2">
                              {sale.customerId && customers.find(c => c.id === sale.customerId)?.phone && (
                                <button 
                                  onClick={() => {
                                    const link = generateWhatsAppLink(sale);
                                    if (link) window.open(link, '_blank');
                                  }}
                                  className="p-2 text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all"
                                  title="Send WhatsApp Receipt"
                                >
                                  <Phone className="w-4 h-4" />
                                </button>
                              )}
                              <button 
                                onClick={() => voidSale(sale)}
                                className="p-2 text-slate-300 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                                title="Void Sale"
                              >
                                <RefreshCw className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </motion.div>
          )}

          {activeTab === 'inventory' && (
            <motion.div
              key="inventory"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="space-y-6"
            >
              <div className="flex justify-between items-center">
                <div className="flex gap-2">
                  <button className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-50">Filter</button>
                  <button className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-600 hover:bg-slate-50">Export</button>
                </div>
                <button 
                  onClick={() => setIsAddingProduct(true)}
                  className="flex items-center gap-2 bg-red-600 text-white px-6 py-3 rounded-xl font-bold hover:bg-red-700 transition-all shadow-lg shadow-red-200"
                >
                  <Plus className="w-5 h-5" />
                  Add New Product
                </button>
              </div>

              <Card>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-50/50">
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Product</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Category</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Stock Level</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Price</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Last Updated</th>
                        <th className="px-6 py-4 text-xs font-bold text-slate-400 uppercase tracking-wider">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredProducts.map(product => (
                        <tr key={product.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center">
                                <Beef className="w-5 h-5 text-slate-400" />
                              </div>
                              <span className="font-bold text-slate-900">{product.name}</span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="text-sm text-slate-600 font-medium">{product.category}</span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <div className="w-24 h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div 
                                  className={cn(
                                    "h-full rounded-full",
                                    product.currentStock <= product.minStockThreshold ? "bg-red-500" : "bg-emerald-500"
                                  )}
                                  style={{ width: `${Math.min((product.currentStock / 50) * 100, 100)}%` }}
                                />
                              </div>
                              <span className={cn(
                                "text-sm font-bold",
                                product.currentStock <= product.minStockThreshold ? "text-red-600" : "text-slate-900"
                              )}>
                                {product.currentStock} {product.unit}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4 font-bold text-slate-900">₹{product.pricePerUnit.toFixed(2)}</td>
                          <td className="px-6 py-4 text-slate-500 text-sm">
                            {safeToDate(product.updatedAt) ? format(safeToDate(product.updatedAt)!, 'MMM d, HH:mm') : 'N/A'}
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex gap-2">
                              <button 
                                onClick={() => {
                                  setEditingProduct(product);
                                  setIsEditingProduct(true);
                                }}
                                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button 
                                onClick={() => handleDeleteProduct(product.id)}
                                className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </motion.div>
          )}

          {activeTab === 'customers' && (
            <motion.div
              key="customers"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {filteredCustomers.map(customer => (
                  <Card key={customer.id} className="p-6 hover:shadow-md transition-shadow cursor-pointer group relative">
                    <div className="absolute top-4 right-4 flex gap-1 opacity-40 group-hover:opacity-100 transition-all">
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingCustomer(customer);
                          setIsEditingCustomer(true);
                        }}
                        className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteCustomer(customer.id);
                        }}
                        className="p-2 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="flex items-start justify-between mb-4">
                      <div className="w-12 h-12 bg-slate-100 rounded-2xl flex items-center justify-center text-xl font-bold text-slate-600 group-hover:bg-red-600 group-hover:text-white transition-colors">
                        {customer.name[0]}
                      </div>
                      <Badge variant="success">Active</Badge>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mb-1">{customer.name}</h3>
                    <div className="space-y-2 mb-6">
                      <div className="flex items-center gap-2 text-slate-500 text-sm">
                        <Phone className="w-3.5 h-3.5" />
                        {customer.phone}
                      </div>
                      {customer.email && (
                        <div className="flex items-center gap-2 text-slate-500 text-sm">
                          <Mail className="w-3.5 h-3.5" />
                          {customer.email}
                        </div>
                      )}
                    </div>
                    <div className="pt-4 border-t border-slate-100 flex justify-between items-center">
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Spent</p>
                        <p className="text-lg font-black text-red-600">₹{customer.totalSpent.toFixed(2)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Last Visit</p>
                        <p className="text-sm font-bold text-slate-900">
                          {safeToDate(customer.lastVisit) ? format(safeToDate(customer.lastVisit)!, 'MMM d') : 'Never'}
                        </p>
                      </div>
                    </div>
                  </Card>
                ))}
                <button 
                  onClick={() => setIsAddingCustomer(true)}
                  className="p-6 rounded-2xl border-2 border-dashed border-slate-200 flex flex-col items-center justify-center gap-3 text-slate-400 hover:border-red-300 hover:text-red-500 transition-all"
                >
                  <Plus className="w-8 h-8" />
                  <span className="font-bold">Add New Customer</span>
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'feedback' && (
            <motion.div
              key="feedback"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <Card className="p-6 bg-gradient-to-br from-red-50 to-white border-red-100">
                  <div className="flex items-center gap-4">
                    <div className="p-3 bg-red-600 rounded-2xl shadow-lg shadow-red-200">
                      <Star className="w-6 h-6 text-white" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Avg Rating</p>
                      <p className="text-2xl font-black text-slate-900">
                        {feedbacks.length > 0 
                          ? (feedbacks.reduce((sum, f) => sum + f.rating, 0) / feedbacks.length).toFixed(1)
                          : '0.0'}
                      </p>
                    </div>
                  </div>
                </Card>
                <Card className="p-6">
                  <div className="flex items-center gap-4">
                    <div className="p-3 bg-emerald-100 rounded-2xl">
                      <MessageSquare className="w-6 h-6 text-emerald-600" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Total Feedback</p>
                      <p className="text-2xl font-black text-slate-900">{feedbacks.length}</p>
                    </div>
                  </div>
                </Card>
                <div className="flex items-end justify-end">
                  <button 
                    onClick={() => setShowFeedbackFilters(!showFeedbackFilters)}
                    className={cn(
                      "flex items-center gap-2 px-6 py-3 rounded-2xl font-bold transition-all",
                      showFeedbackFilters ? "bg-red-600 text-white" : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-50"
                    )}
                  >
                    <Filter className="w-4 h-4" />
                    {showFeedbackFilters ? 'Hide Filters' : 'Show Filters'}
                  </button>
                </div>
              </div>

              <AnimatePresence>
                {showFeedbackFilters && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <Card className="p-6 bg-slate-50/50 border-slate-100">
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Start Date</label>
                          <input 
                            type="date" 
                            value={feedbackFilters.startDate}
                            onChange={(e) => setFeedbackFilters(prev => ({ ...prev, startDate: e.target.value }))}
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">End Date</label>
                          <input 
                            type="date" 
                            value={feedbackFilters.endDate}
                            onChange={(e) => setFeedbackFilters(prev => ({ ...prev, endDate: e.target.value }))}
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Customer Name</label>
                          <input 
                            type="text" 
                            placeholder="Search customer..."
                            value={feedbackFilters.customerName}
                            onChange={(e) => setFeedbackFilters(prev => ({ ...prev, customerName: e.target.value }))}
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Rating</label>
                          <select 
                            value={feedbackFilters.rating}
                            onChange={(e) => setFeedbackFilters(prev => ({ ...prev, rating: e.target.value }))}
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-red-500/20 outline-none"
                          >
                            <option value="All">All Ratings</option>
                            <option value="5">5 Stars</option>
                            <option value="4">4 Stars</option>
                            <option value="3">3 Stars</option>
                            <option value="2">2 Stars</option>
                            <option value="1">1 Star</option>
                          </select>
                        </div>
                      </div>
                      <div className="mt-4 flex justify-end">
                        <button 
                          onClick={() => setFeedbackFilters({ startDate: '', endDate: '', customerName: '', rating: 'All' })}
                          className="text-xs font-bold text-red-600 hover:text-red-700"
                        >
                          Reset Filters
                        </button>
                      </div>
                    </Card>
                  </motion.div>
                )}
              </AnimatePresence>

              <Card>
                <div className="p-6 border-b border-slate-100 flex justify-between items-center">
                  <h2 className="font-bold text-slate-900">Customer Feedback</h2>
                  <p className="text-xs text-slate-400 font-bold uppercase tracking-wider">
                    Showing {filteredFeedbacks.length} entries
                  </p>
                </div>
                <div className="divide-y divide-slate-100">
                  {filteredFeedbacks.map(f => (
                    <div key={f.id} className="p-6 hover:bg-slate-50/50 transition-colors group">
                      <div className="flex justify-between items-start mb-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-slate-900">{f.customerName || 'Anonymous Customer'}</p>
                            {(appUser?.role === 'ADMIN' || user?.email?.toLowerCase() === "prasanthethiraj19@gmail.com") && (
                              <button 
                                onClick={() => handleDeleteFeedback(f.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-all"
                                title="Delete Feedback"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="text-xs text-slate-400">Order #{f.saleId.slice(-6).toUpperCase()}</p>
                        </div>
                        <div className="flex gap-1">
                          {[1, 2, 3, 4, 5].map(star => (
                            <Star 
                              key={star} 
                              className={cn("w-4 h-4", star <= f.rating ? "text-amber-400 fill-amber-400" : "text-slate-200")} 
                            />
                          ))}
                        </div>
                      </div>
                      <p className="text-slate-600 text-sm leading-relaxed">{f.comment || 'No comment provided.'}</p>
                      <p className="text-[10px] text-slate-400 mt-4 font-medium uppercase tracking-wider">
                        {safeToDate(f.timestamp) ? format(safeToDate(f.timestamp)!, 'MMM d, yyyy • HH:mm') : 'N/A'}
                      </p>
                    </div>
                  ))}
                  {filteredFeedbacks.length === 0 && (
                    <div className="p-12 text-center">
                      <MessageSquare className="w-12 h-12 text-slate-100 mx-auto mb-3" />
                      <p className="text-slate-400">No feedback found matching your filters.</p>
                    </div>
                  )}
                </div>
              </Card>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Add Product Modal */}
      <AnimatePresence>
        {isAddingProduct && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAddingProduct(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h2 className="text-xl font-bold text-slate-900">Add New Product</h2>
                <button onClick={() => setIsAddingProduct(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <div className="p-8 space-y-6">
                <div className="grid grid-cols-2 gap-6">
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Product Name</label>
                    <input 
                      type="text" 
                      value={newProduct.name}
                      onChange={(e) => setNewProduct({...newProduct, name: e.target.value})}
                      placeholder="e.g. Premium Ribeye Steak" 
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Category</label>
                    <select 
                      value={newProduct.category}
                      onChange={(e) => setNewProduct({...newProduct, category: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    >
                      <option>Beef</option>
                      <option>Poultry</option>
                      <option>Pork</option>
                      <option>Lamb</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Unit</label>
                    <select 
                      value={newProduct.unit}
                      onChange={(e) => setNewProduct({...newProduct, unit: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    >
                      <option>kg</option>
                      <option>lb</option>
                      <option>piece</option>
                      <option>pack</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Price per Unit (₹/kg)</label>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                      <input 
                        type="number" 
                        value={newProduct.pricePerUnit}
                        onChange={(e) => setNewProduct({...newProduct, pricePerUnit: parseFloat(e.target.value)})}
                        className="w-full pl-8 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Initial Stock</label>
                    <div className="flex gap-2">
                      <input 
                        type="number" 
                        value={newProduct.currentStock}
                        onChange={(e) => setNewProduct({...newProduct, currentStock: parseFloat(e.target.value)})}
                        className="flex-1 p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                      />
                      <select 
                        value={newProduct.stockUnit}
                        onChange={(e) => setNewProduct({...newProduct, stockUnit: e.target.value as 'kg' | 'g'})}
                        className="w-20 p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20 font-bold"
                      >
                        <option value="kg">kg</option>
                        <option value="g">g</option>
                      </select>
                    </div>
                  </div>
                </div>
                <button
                  onClick={handleAddProduct}
                  className="w-full bg-red-600 text-white py-5 rounded-2xl font-bold hover:bg-red-700 transition-all shadow-xl shadow-red-200 text-lg"
                >
                  Save Product
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Edit Product Modal */}
      <AnimatePresence>
        {isEditingProduct && editingProduct && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditingProduct(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h2 className="text-xl font-bold text-slate-900">Edit Product</h2>
                <button onClick={() => setIsEditingProduct(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <div className="p-8 space-y-6">
                <div className="grid grid-cols-2 gap-6">
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Product Name</label>
                    <input 
                      type="text" 
                      value={editingProduct.name}
                      onChange={(e) => setEditingProduct({...editingProduct, name: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Category</label>
                    <select 
                      value={editingProduct.category}
                      onChange={(e) => setEditingProduct({...editingProduct, category: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    >
                      <option>Beef</option>
                      <option>Poultry</option>
                      <option>Pork</option>
                      <option>Lamb</option>
                      <option>Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Unit</label>
                    <select 
                      value={editingProduct.unit}
                      onChange={(e) => setEditingProduct({...editingProduct, unit: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    >
                      <option>kg</option>
                      <option>lb</option>
                      <option>piece</option>
                      <option>pack</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Price per Unit (₹/kg)</label>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold">₹</span>
                      <input 
                        type="number" 
                        value={editingProduct.pricePerUnit}
                        onChange={(e) => setEditingProduct({...editingProduct, pricePerUnit: parseFloat(e.target.value)})}
                        className="w-full pl-8 pr-4 py-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Current Stock</label>
                    <div className="flex gap-2">
                      <input 
                        type="number" 
                        value={editingProduct.currentStock}
                        onChange={(e) => setEditingProduct({...editingProduct, currentStock: parseFloat(e.target.value)})}
                        className="flex-1 p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                      />
                      <select 
                        value={editingProduct.stockUnit || 'kg'}
                        onChange={(e) => setEditingProduct({...editingProduct, stockUnit: e.target.value as 'kg' | 'g'})}
                        className="w-20 p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20 font-bold"
                      >
                        <option value="kg">kg</option>
                        <option value="g">g</option>
                      </select>
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">* Changing unit here only affects how you enter the number above.</p>
                  </div>
                </div>
                <button
                  onClick={handleUpdateProduct}
                  className="w-full bg-red-600 text-white py-5 rounded-2xl font-bold hover:bg-red-700 transition-all shadow-xl shadow-red-200 text-lg"
                >
                  Update Product
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Add Customer Modal */}
      <AnimatePresence>
        {isAddingCustomer && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsAddingCustomer(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h2 className="text-xl font-bold text-slate-900">Add New Customer</h2>
                <button onClick={() => setIsAddingCustomer(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <div className="p-8 space-y-6">
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Full Name</label>
                    <input 
                      type="text" 
                      value={newCustomer.name}
                      onChange={(e) => setNewCustomer({...newCustomer, name: e.target.value})}
                      placeholder="e.g. John Doe" 
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Phone Number</label>
                    <input 
                      type="tel" 
                      value={newCustomer.phone}
                      onChange={(e) => setNewCustomer({...newCustomer, phone: e.target.value})}
                      placeholder="e.g. +91 98765 43210" 
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Email (Optional)</label>
                    <input 
                      type="email" 
                      value={newCustomer.email}
                      onChange={(e) => setNewCustomer({...newCustomer, email: e.target.value})}
                      placeholder="e.g. john@example.com" 
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Notes</label>
                    <textarea 
                      value={newCustomer.notes}
                      onChange={(e) => setNewCustomer({...newCustomer, notes: e.target.value})}
                      placeholder="Any preferences or details..." 
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20 h-24"
                    />
                  </div>
                </div>
                <button
                  onClick={handleAddCustomer}
                  className="w-full bg-red-600 text-white py-5 rounded-2xl font-bold hover:bg-red-700 transition-all shadow-xl shadow-red-200 text-lg"
                >
                  Save Customer
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Edit Customer Modal */}
      <AnimatePresence>
        {isEditingCustomer && editingCustomer && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditingCustomer(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <h2 className="text-xl font-bold text-slate-900">Edit Customer</h2>
                <button onClick={() => setIsEditingCustomer(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <div className="p-8 space-y-6">
                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Full Name</label>
                    <input 
                      type="text" 
                      value={editingCustomer.name}
                      onChange={(e) => setEditingCustomer({...editingCustomer, name: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Phone Number</label>
                    <input 
                      type="tel" 
                      value={editingCustomer.phone}
                      onChange={(e) => setEditingCustomer({...editingCustomer, phone: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Email (Optional)</label>
                    <input 
                      type="email" 
                      value={editingCustomer.email}
                      onChange={(e) => setEditingCustomer({...editingCustomer, email: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Notes</label>
                    <textarea 
                      value={editingCustomer.notes}
                      onChange={(e) => setEditingCustomer({...editingCustomer, notes: e.target.value})}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20 h-24"
                    />
                  </div>
                </div>
                <button
                  onClick={handleUpdateCustomer}
                  className="w-full bg-red-600 text-white py-5 rounded-2xl font-bold hover:bg-red-700 transition-all shadow-xl shadow-red-200 text-lg"
                >
                  Update Customer
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Confirmation Modal */}
      <AnimatePresence>
        {confirmDialog.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden p-8 text-center"
            >
              <div className={cn(
                "w-16 h-16 rounded-2xl flex items-center justify-center mx-auto mb-6",
                confirmDialog.type === 'danger' ? "bg-red-100 text-red-600" : "bg-blue-100 text-blue-600"
              )}>
                <AlertTriangle className="w-8 h-8" />
              </div>
              <h2 className="text-2xl font-bold text-slate-900 mb-2">{confirmDialog.title}</h2>
              <p className="text-slate-500 mb-8">{confirmDialog.message}</p>
              <div className="flex gap-4">
                <button
                  onClick={() => setConfirmDialog(prev => ({ ...prev, isOpen: false }))}
                  className="flex-1 py-4 rounded-2xl font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-all"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmDialog.onConfirm}
                  className={cn(
                    "flex-1 py-4 rounded-2xl font-bold text-white transition-all shadow-lg",
                    confirmDialog.type === 'danger' ? "bg-red-600 hover:bg-red-700 shadow-red-200" : "bg-blue-600 hover:bg-blue-700 shadow-blue-200"
                  )}
                >
                  Confirm
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Sales Export Modal */}
      <AnimatePresence>
        {isExportModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsExportModalOpen(false)}
              className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-red-100 rounded-xl text-red-600">
                    <Download className="w-5 h-5" />
                  </div>
                  <h2 className="text-xl font-bold text-slate-900">Export Sales Report</h2>
                </div>
                <button onClick={() => setIsExportModalOpen(false)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <div className="p-8 space-y-6">
                <div className="grid grid-cols-2 gap-6">
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Start Date</label>
                    <input 
                      type="date" 
                      value={exportFilters.startDate}
                      onChange={(e) => setExportFilters(prev => ({ ...prev, startDate: e.target.value }))}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">End Date</label>
                    <input 
                      type="date" 
                      value={exportFilters.endDate}
                      onChange={(e) => setExportFilters(prev => ({ ...prev, endDate: e.target.value }))}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-xs font-bold text-slate-400 uppercase mb-2">Customer</label>
                    <select 
                      value={exportFilters.customerId}
                      onChange={(e) => setExportFilters(prev => ({ ...prev, customerId: e.target.value }))}
                      className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl focus:outline-none focus:ring-2 focus:ring-red-500/20"
                    >
                      <option value="All">All Customers</option>
                      {customers.map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 pt-4">
                  <button
                    onClick={() => handleExportSales('pdf')}
                    className="flex items-center justify-center gap-2 bg-slate-900 text-white py-4 rounded-2xl font-bold hover:bg-slate-800 transition-all shadow-lg"
                  >
                    <FileText className="w-5 h-5" />
                    Download PDF
                  </button>
                  <button
                    onClick={() => handleExportSales('excel')}
                    className="flex items-center justify-center gap-2 bg-emerald-600 text-white py-4 rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg"
                  >
                    <TableIcon className="w-5 h-5" />
                    Download Excel
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Toast Notification */}
      <AnimatePresence>
        {toast.show && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[110]"
          >
            <div className={cn(
              "px-6 py-3 rounded-2xl shadow-2xl flex items-center gap-3 font-bold text-white",
              toast.type === 'success' ? "bg-emerald-600" : "bg-red-600"
            )}>
              {toast.type === 'success' ? <div className="w-2 h-2 bg-white rounded-full animate-pulse" /> : <AlertTriangle className="w-4 h-4" />}
              {toast.message}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FeatherBoneApp />
    </ErrorBoundary>
  );
}
