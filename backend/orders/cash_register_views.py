from decimal import Decimal, InvalidOperation
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils import timezone
from .models import BranchCashRegister, Order
from restaurants.models import Branch
from config.admin_utils import get_managed_branch, get_managed_restaurant
from users.admin_views import IsSuperUser

class BranchCashRegisterView(APIView):
    """
    GET /api/orders/cash-register/
      Query params: date (YYYY-MM-DD), branch_id
      Branch Managers get their assigned branch; Super Admin gets all.

    POST /api/orders/cash-register/
      Body: {
        "branch_id": int,
        "date": "YYYY-MM-DD",
        "total_cod_handed_over": 15500.00,
        "notes": "Rider cash turned over to HQ"
      }
    """
    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        user = request.user
        branch_id = request.query_params.get('branch_id')
        date_str = request.query_params.get('date', timezone.now().strftime('%Y-%m-%d'))

        qs = BranchCashRegister.objects.select_related('branch', 'submitted_by', 'verified_by')

        if not user.is_superuser:
            managed_branch = get_managed_branch(user)
            if managed_branch:
                qs = qs.filter(branch=managed_branch)
            else:
                managed_rest = get_managed_restaurant(user)
                if managed_rest:
                    qs = qs.filter(branch__restaurant=managed_rest)
                else:
                    return Response([])
        elif branch_id:
            qs = qs.filter(branch_id=branch_id)

        if date_str:
            qs = qs.filter(date=date_str)

        results = []
        for cr in qs:
            results.append({
                'id': cr.id,
                'branch_id': cr.branch_id,
                'branch_name': cr.branch.name,
                'restaurant_name': cr.branch.restaurant.name,
                'date': str(cr.date),
                'submitted_by': cr.submitted_by.username if cr.submitted_by else 'N/A',
                'total_orders_count': cr.total_orders_count,
                'total_cod_collected': str(cr.total_cod_collected),
                'total_cod_handed_over': str(cr.total_cod_handed_over),
                'discrepancy_amount': str(cr.discrepancy_amount),
                'is_verified_by_admin': cr.is_verified_by_admin,
                'verified_by': cr.verified_by.username if cr.verified_by else None,
                'verified_at': cr.verified_at.isoformat() if cr.verified_at else None,
                'notes': cr.notes or '',
            })

        return Response(results)

    def post(self, request):
        user = request.user
        branch_id = request.data.get('branch_id')
        date_str = request.data.get('date', timezone.now().strftime('%Y-%m-%d'))
        raw_handed_over = request.data.get('total_cod_handed_over')
        notes = str(request.data.get('notes', '') or '').strip()

        if not branch_id or raw_handed_over is None:
            return Response({'error': 'branch_id and total_cod_handed_over are required.'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            handed_over = Decimal(str(raw_handed_over))
            if not handed_over.is_finite() or handed_over < Decimal('0.00'):
                return Response({'error': 'total_cod_handed_over must be a non-negative amount.'}, status=status.HTTP_400_BAD_REQUEST)
        except (InvalidOperation, ValueError, TypeError):
            return Response({'error': 'total_cod_handed_over must be a valid decimal amount.'}, status=status.HTTP_400_BAD_REQUEST)

        branch = Branch.objects.select_related('restaurant').filter(pk=branch_id).first()
        if not branch:
            return Response({'error': 'Branch not found.'}, status=status.HTTP_404_NOT_FOUND)

        # Strict tenant/branch scope for non-superuser staff managers (fail closed!)
        if not user.is_superuser:
            managed_branch = get_managed_branch(user)
            managed_rest = get_managed_restaurant(user)
            if managed_branch:
                if branch.id != managed_branch.id:
                    return Response({'error': 'Unauthorized to submit cash register for another branch.'}, status=status.HTTP_403_FORBIDDEN)
            elif managed_rest:
                if branch.restaurant_id != managed_rest.id:
                    return Response({'error': 'Unauthorized to submit cash register for another restaurant.'}, status=status.HTTP_403_FORBIDDEN)
            else:
                return Response({'error': 'Unauthorized: no branch or restaurant management rights.'}, status=status.HTTP_403_FORBIDDEN)

        # Calculate actual COD collected for this branch and date from Delivered COD orders
        orders_qs = Order.objects.filter(
            branch=branch,
            payment_method='cod',
            status='delivered',
            created_at__date=date_str
        )
        total_orders = orders_qs.count()
        total_collected = sum((o.total for o in orders_qs), Decimal('0.00'))

        existing = BranchCashRegister.objects.filter(branch=branch, date=date_str).first()
        if existing:
            if existing.is_verified_by_admin and not user.is_superuser:
                return Response(
                    {'error': 'Verified cash register entries cannot be modified.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            existing.submitted_by = user
            existing.total_orders_count = total_orders
            existing.total_cod_collected = total_collected
            existing.total_cod_handed_over = handed_over
            existing.notes = notes
            existing.save()
            register = existing
        else:
            register = BranchCashRegister.objects.create(
                branch=branch,
                date=date_str,
                submitted_by=user,
                total_orders_count=total_orders,
                total_cod_collected=total_collected,
                total_cod_handed_over=handed_over,
                notes=notes,
            )

        return Response({
            'success': True,
            'id': register.id,
            'branch_name': register.branch.name,
            'date': str(register.date),
            'total_cod_collected': str(register.total_cod_collected),
            'total_cod_handed_over': str(register.total_cod_handed_over),
            'discrepancy_amount': str(register.discrepancy_amount),
            'is_verified_by_admin': register.is_verified_by_admin,
            'message': 'Daily Branch Cash Register saved successfully.'
        })


class VerifyCashRegisterView(APIView):
    """
    POST /api/orders/cash-register/<pk>/verify/
    Super Admin confirmation of branch cash register.
    """
    permission_classes = [IsSuperUser]

    def post(self, request, pk):
        try:
            register = BranchCashRegister.objects.get(pk=pk)
        except BranchCashRegister.DoesNotExist:
            return Response({'error': 'Cash register entry not found.'}, status=status.HTTP_404_NOT_FOUND)

        register.is_verified_by_admin = True
        register.verified_by = request.user
        register.verified_at = timezone.now()
        register.save()

        return Response({
            'success': True,
            'message': f'Cash register for {register.branch.name} ({register.date}) verified successfully by Super Admin.'
        })
